"""WorkerDetector: subclass of the UNMODIFIED main.SMSPhishingDetector.

It overrides only the tool-level methods so that every real step is timed and recorded and
every network tool is bounded and SSRF-checked. Prompts, pipeline order, and decision logic
are inherited unchanged from main.py (branch Tri_Test_Models). Public step summaries are
short facts; raw model reasoning ("rationales") is never copied into steps.
"""
import os
import re
import subprocess
import threading
from types import SimpleNamespace
from typing import Any, Callable, Dict, List, Optional
from urllib.parse import urlsplit

import requests

from . import netguard
from .netguard import BlockedURL
from .recorder import DeadlineExceeded, PublicError, Recorder, short
from .settings import Settings

from main import SMSPhishingDetector  # noqa: E402  (repo root is on sys.path via worker/__init__)
from config import http_request_header  # noqa: E402

NO_INFO = "There is no information known about the URL. The URL might be invalid or expired."
SUMMARY_FAILED = "Could not analyze content"
FRIENDLY_FAILED = "Unable to generate user-friendly analysis."
_RAISE = object()
# "No value" markers some models put INSIDE the list (e.g. "URLs": ["non"]); the prompt asks for "non".
PLACEHOLDERS = {"non", "none", "null", "n/a", "na", "no", "-"}
# Links written in the SMS itself: scheme or "www." prefix (bare domains are left to the model).
URL_IN_TEXT = re.compile(r"(?i)\b(?:https?://|www\.)[^\s<>\"'`]+")
URL_TRAILING = ".,;:!?)]}>'\"…"


def urls_in_text(text: str) -> List[str]:
    """Links that appear verbatim in the SMS, in order, without duplicates or trailing punctuation."""
    out: List[str] = []
    for m in URL_IN_TEXT.finditer(text or ""):
        u = m.group(0).rstrip(URL_TRAILING)
        if len(u) > 4 and _url_key(u) not in {_url_key(x) for x in out}:
            out.append(u)
    return out


def _url_key(u: str) -> str:
    u = u.strip().lower()
    u = re.sub(r"^https?://", "", u)
    return u.rstrip("/")


PER_URL_STEPS = {"redirect_chain", "page_text", "page_summary", "domain_info", "screenshot_capture",
                 "screenshot_description"}


class ToolError(PublicError):
    pass


def run_with_timeout(fn: Callable[[], Any], timeout: float) -> Any:
    """Run fn in a daemon thread; raise TimeoutError if it does not finish in time."""
    box: Dict[str, Any] = {}

    def target():
        try:
            box["v"] = fn()
        except BaseException as e:  # noqa: BLE001
            box["e"] = e

    t = threading.Thread(target=target, daemon=True)
    t.start()
    t.join(timeout)
    if t.is_alive():
        raise TimeoutError("timeout")
    if "e" in box:
        raise box["e"]
    return box.get("v")


def _host(url: str) -> str:
    try:
        return urlsplit(url).hostname or "?"
    except ValueError:
        return "?"


_IMAGE_URL = re.compile(r"https://[^\s\"'<>()]+\.(?:png|jpe?g|webp)(?:\?[^\s\"'<>()]*)?", re.I)


def jina_image_url(resp) -> Optional[str]:
    """Screenshot URL from a Jina Reader response (JSON with data.screenshotUrl, or plain text)."""
    try:
        data = (resp.json() or {}).get("data")
    except (ValueError, AttributeError):
        data = None
    if isinstance(data, dict):
        for k in ("screenshotUrl", "pageshotUrl", "screenshot"):
            v = data.get(k)
            if isinstance(v, str) and v.startswith(("https://", "http://")):  # http is rejected later
                return v
    m = _IMAGE_URL.search(getattr(resp, "text", "") or "")
    return m.group(0) if m else None


def whois_facts(raw: str) -> Dict[str, Any]:
    """Registrar and dates from python-whois output (a JSON dump); missing fields are None."""
    import json
    from datetime import datetime, timezone
    try:
        d = json.loads(raw)
    except (ValueError, TypeError):
        d = {}

    def first(v):
        return v[0] if isinstance(v, list) and v else v

    def day(v):
        m = re.match(r"(\d{4}-\d{2}-\d{2})", str(first(v) or ""))
        return m.group(1) if m else None
    created = day(d.get("creation_date"))
    if created is None:
        m = re.search(r'"creation_date":\s*(?:\[\s*)?"?(\d{4}-\d{2}-\d{2})', raw or "")
        created = m.group(1) if m else None
    age = None
    if created:
        age = (datetime.now(timezone.utc).date() - datetime.strptime(created, "%Y-%m-%d").date()).days
    reg = first(d.get("registrar"))
    return {"registrar": short(reg, 80) if reg else None, "creation_date": created,
            "expiration_date": day(d.get("expiration_date")), "age_days": age}


def _is_image(head: bytes) -> bool:
    return (head.startswith(b"\x89PNG\r\n\x1a\n") or head.startswith(b"\xff\xd8\xff")
            or (head[:4] == b"RIFF" and head[8:12] == b"WEBP"))


class WorkerDetector(SMSPhishingDetector):
    def __init__(self, cfg: Settings, rec: Recorder):
        super().__init__(cfg.llm_api_key or "none", cfg.jina_api_key, cfg.google_api_key, cfg.google_cx,
                         model=cfg.llm_model, base_url=cfg.llm_base_url)
        # Bound every LLM call (the OpenAI client default is 10 minutes and 2 retries).
        self.openai_client = self.openai_client.with_options(timeout=cfg.llm_timeout_s, max_retries=1)
        self.cfg, self.rec = cfg, rec
        self.llm_calls = 0           # every chat-completion attempt made by the pipeline
        self.llm_errors: List[str] = []   # exception class names (main.py swallows them)
        self._step_llm_mark = 0
        self._wrap_llm()
        self.verdict_ok = False
        self.final_failed_reason = "model returned no valid decision"
        self.friendly_ok = False
        self.extraction_normalized = False
        self._brand_errors: List[str] = []
        self._url_index, self._cur_url = -1, None     # which SMS URL the URL tools are working on
        self.extracted_urls: List[str] = []
        self.urls_from_text: List[str] = []      # links the backend fallback added (model missed them)
        self.extracted_brands: List[str] = []

    # ---- helpers ------------------------------------------------------------------------
    def _wrap_llm(self):
        """Observe LLM calls without changing them: main.py swallows provider errors, so without
        this a quota error (HTTP 429) is indistinguishable from a model that answered badly."""
        real_create = self.openai_client.chat.completions.create

        cfg = self.cfg

        def create(*args, **kwargs):
            # Per-model transport options from the registry; prompts and messages are untouched.
            if not cfg.llm_json_mode:
                kwargs.pop("response_format", None)   # main.py already retries without it
            if cfg.llm_extra_body:
                kwargs["extra_body"] = {**cfg.llm_extra_body, **(kwargs.get("extra_body") or {})}
            self.llm_calls += 1
            try:
                return real_create(*args, **kwargs)
            except Exception as e:  # noqa: BLE001
                self.llm_errors.append(type(e).__name__)
                raise

        self.openai_client = SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(create=create)))

    def _llm_fail(self, default: str) -> "ToolError":
        """ToolError for a failed LLM step; names the provider error if one happened in this step."""
        new = self.llm_errors[self._step_llm_mark:]
        return ToolError(f"{default} (LLM provider error: {new[-1]})" if new else default)

    def _run(self, name, source, kind, fn, fallback=_RAISE):
        """Run fn(handle) inside a recorded step; on error return fallback (or re-raise)."""
        self._step_llm_mark = len(self.llm_errors)
        try:
            with self.rec.step(name, source, kind) as h:
                if name in PER_URL_STEPS and self._url_index >= 0:
                    h.url, h.url_index = self._cur_url, self._url_index
                return fn(h)
        except Exception:
            if fallback is _RAISE:
                raise
            return fallback() if callable(fallback) else fallback

    # ---- step 1: extraction (LLM) ---------------------------------------------------------
    def _extract_urls_and_brands(self, sms_message: str) -> Dict:
        def work(h):
            r = SMSPhishingDetector._extract_urls_and_brands(self, sms_message)
            if not isinstance(r, dict) or not all(k in r for k in ("is_URL", "URLs", "is_brand", "brands")):
                raise self._llm_fail("model returned no valid extraction JSON")
            r = self._normalize_extraction(r)
            r = self._add_missed_urls(r, sms_message)
            urls = r["URLs"] if isinstance(r["URLs"], list) else []
            brands = r["brands"] if isinstance(r["brands"], list) else []
            self.extracted_urls, self.extracted_brands = [str(u) for u in urls], [str(b) for b in brands]
            h.data = {"urls": self.extracted_urls, "brands": self.extracted_brands,
                      "urls_added_by_backend": list(self.urls_from_text)}
            note = " (malformed model output normalized)" if self.extraction_normalized else ""
            if self.urls_from_text:
                note += f" ({len(self.urls_from_text)} link(s) the model missed were taken from the SMS text)"
            h.ok(f"{len(urls)} URL(s), {len(brands)} brand(s) extracted{note}")
            if brands:
                h.evidence_text = f"{len(urls)} URL(s); brands: {', '.join(map(str, brands))[:150]}{note}"
            return r
        return self._run("extract_urls_brands", "llm", "sms_extraction", work)

    def _add_missed_urls(self, r: Dict, sms_message: str) -> Dict:
        """Fallback (deviation from the paper): links written verbatim in the SMS that the model did
        not return are added, up to max_urls. Nothing is invented: every added URL is in the text."""
        if not self.cfg.url_fallback:
            return r
        have = r["URLs"] if isinstance(r["URLs"], list) else []
        keys = {_url_key(u) for u in have}
        missed = [u for u in urls_in_text(sms_message) if _url_key(u) not in keys]
        room = max(0, self.cfg.max_urls - len(have))
        if missed and room:
            self.urls_from_text = missed[:room]
            r["URLs"] = have + self.urls_from_text
            r["is_URL"] = True
        return r

    def _normalize_extraction(self, r: Dict) -> Dict:
        """Structural guards only (types/caps); never invents a URL or brand."""
        urls, brands = r.get("URLs"), r.get("brands")
        if isinstance(urls, str) and urls.strip().lower() != "non":
            r["URLs"], self.extraction_normalized = [urls.strip()], True
        if isinstance(r["URLs"], list):
            clean = [u.strip() for u in r["URLs"] if isinstance(u, str) and u.strip()
                     and u.strip().lower() not in PLACEHOLDERS]
            if clean != r["URLs"]:
                self.extraction_normalized = True
            if len(clean) > self.cfg.max_urls:
                clean, self.extraction_normalized = clean[: self.cfg.max_urls], True
            r["URLs"] = clean if clean else "non"
            if not clean:
                r["is_URL"] = False
        if isinstance(brands, str) and brands.strip().lower() != "non":
            r["brands"], self.extraction_normalized = [brands.strip()], True
        if isinstance(r["brands"], list):
            kept = [b for b in r["brands"] if isinstance(b, str) and b.strip() and b.strip().lower() not in PLACEHOLDERS]
            if kept != r["brands"]:
                self.extraction_normalized = True
            r["brands"] = kept
        if not isinstance(r["brands"], list) or not r["brands"]:
            if r.get("is_brand"):
                self.extraction_normalized = True
            r["is_brand"] = False
        return r

    # ---- step 2: URL tools ---------------------------------------------------------------
    def _normalize_url(self, url: str) -> str:
        # main._analyze_urls calls this once at the start of each URL: use it to track the index.
        self._url_index += 1
        self._cur_url = url
        return SMSPhishingDetector._normalize_url(self, url)

    def _expand_url(self, url: str) -> Optional[str]:
        chain, err = netguard.follow_redirects(url, http_request_header, self.cfg.http_timeout_s,
                                               self.cfg.max_redirects)
        return chain[-1][0] if chain and not err else None

    def _get_redirect_chain(self, url: str):
        def work(h):
            chain, err = netguard.follow_redirects(url, http_request_header, self.cfg.http_timeout_s,
                                                   self.cfg.max_redirects)
            if err or not chain:
                raise ToolError(err or "no response")
            hosts = " → ".join(_host(u) for u, _ in chain)
            h.data = {"hops": [{"host": _host(u), "status": s} for u, s in chain], "final_url": chain[-1][0]}
            h.ok(f"{len(chain) - 1} redirect(s): {hosts}; final HTTP status {chain[-1][1]}")
            return chain
        return self._run("redirect_chain", "requests.head", "redirect_chain", work, fallback="non")

    def _analyze_html_content(self, url: str):
        def work(h):
            try:
                netguard.validate_url(url)
            except BlockedURL as e:
                raise ToolError(str(e))
            content, summary = SMSPhishingDetector._analyze_html_content(self, url)
            if content == NO_INFO:
                raise ToolError("Jina Reader request failed or timed out")
            title = re.search(r"^Title:[ \t]*(.+)$", content, re.M)
            h.data = {"title": short(title.group(1), 200) if title else None, "chars": len(content)}
            h.ok(f"{len(content)} characters of page text retrieved via Jina Reader")
            return content, summary
        return self._run("page_text", "jina-reader", "page_text", work, fallback=(NO_INFO, NO_INFO))

    def _summarize_html_content(self, content: str) -> str:
        def work(h):
            out = SMSPhishingDetector._summarize_html_content(self, content)
            if out == SUMMARY_FAILED:
                raise self._llm_fail("model did not return a valid summary JSON")
            h.ok("page summarized by the LLM")
            h.evidence_text = out
            h.data = {"summary": short(out, 600)}
            return out
        return self._run("page_summary", "llm", "page_summary", work, fallback=SUMMARY_FAILED)

    def _get_domain_info(self, url: str) -> str:
        def work(h):
            if not netguard.host_is_public(url):
                raise ToolError("blocked by SSRF policy: non-public or invalid host")
            try:
                out = run_with_timeout(lambda: SMSPhishingDetector._get_domain_info(self, url),
                                       self.cfg.whois_timeout_s)
            except TimeoutError:
                raise ToolError("WHOIS lookup timed out")
            if out == "non" or not out:
                raise ToolError("WHOIS lookup returned no record")
            h.data = whois_facts(out)
            reg = re.search(r'"registrar":\s*"([^"]{1,80})"', out)
            created = re.search(r'"creation_date":\s*(?:\[\s*)?"?(\d{4}-\d{2}-\d{2})', out)
            bits = [f"registrar: {reg.group(1)}" if reg else None,
                    f"created: {created.group(1)}" if created else None]
            h.ok("WHOIS record retrieved" + ("; " + ", ".join(b for b in bits if b) if any(bits) else ""))
            return out
        return self._run("domain_info", "python-whois", "domain_info", work, fallback="non")

    # ---- screenshot ------------------------------------------------------------------------
    def _analyze_screenshot(self, url: str, output_dir: str, idx: int):
        if not self.cfg.llm_vision:
            # The model cannot read images: do not fetch a screenshot at all (saves Jina quota).
            for name, source, kind in (("screenshot_capture", self._shot_source(), "screenshot"),
                                       ("screenshot_description", "llm-vision", "screenshot_description")):
                self._run(name, source, kind, lambda h: h.skip("skipped: the selected model has no image input"))
            return "non", "non"
        return SMSPhishingDetector._analyze_screenshot(self, url, output_dir, idx)

    def _shot_source(self) -> str:
        return "jina-reader" if self.cfg.screenshot_provider == "jina" else "puppeteer"

    def _take_screenshot(self, url: str, screenshot_path: str):
        if self.cfg.screenshot_provider == "jina":
            return self._run("screenshot_capture", "jina-reader", "screenshot",
                             lambda h: self._jina_screenshot(url, screenshot_path, h))  # raise -> original catches

        def work(h):
            netguard.validate_url(url)  # raises BlockedURL with a public reason
            env = dict(os.environ)
            try:
                proc = subprocess.run(["node", self.cfg.crawler_script, url, screenshot_path],
                                      timeout=self.cfg.screenshot_timeout_s, capture_output=True,
                                      text=True, env=env)
            except subprocess.TimeoutExpired:
                raise ToolError("screenshot timed out")
            except OSError:
                raise ToolError("node/Chrome not available")
            if proc.returncode != 0:
                err = proc.stderr or ""
                if "BLOCKED_BY_CLIENT" in err or "SSRF_BLOCKED" in err:
                    raise ToolError("blocked by SSRF policy during navigation")
                raise ToolError("browser could not load the page")
            size = os.path.getsize(screenshot_path)
            if size > self.cfg.max_screenshot_bytes:
                os.remove(screenshot_path)
                raise ToolError("screenshot exceeds size limit")
            h.data = {"captured": True}
            h.ok(f"page screenshot captured ({size // 1024} KB)")
        return self._run("screenshot_capture", "puppeteer", "screenshot", work)  # raise -> original catches

    def _jina_screenshot(self, url: str, screenshot_path: str, h) -> None:
        """Ask Jina Reader to render the page; only Jina's servers visit the URL. We then download
        the image from an allow-listed Jina host (never from the SMS URL itself)."""
        try:
            netguard.validate_url(url)
        except BlockedURL as e:
            raise ToolError(str(e))
        headers = {"Accept": "application/json", "X-Return-Format": "screenshot"}
        if self.cfg.jina_api_key:
            headers["Authorization"] = f"Bearer {self.cfg.jina_api_key}"
        try:
            r = requests.get(f"https://r.jina.ai/{url}", headers=headers,
                             timeout=self.cfg.jina_screenshot_timeout_s)
        except requests.Timeout:
            raise ToolError("Jina screenshot timed out")
        except requests.RequestException:
            raise ToolError("Jina screenshot request failed")
        if r.status_code == 429:
            raise ToolError("Jina rate limit reached")
        if r.status_code >= 400:
            raise ToolError(f"Jina returned HTTP {r.status_code}")
        image_url = jina_image_url(r)
        if not image_url:
            raise ToolError("Jina returned no screenshot")
        size = self._download_image(image_url, screenshot_path)
        h.data = {"captured": True}
        h.ok(f"page screenshot captured via Jina Reader ({size // 1024} KB)")

    def _download_image(self, image_url: str, path: str) -> int:
        parts = urlsplit(image_url)
        host = (parts.hostname or "").lower()
        if parts.scheme != "https" or not any(host == a or host.endswith("." + a) for a in self.cfg.jina_image_hosts):
            raise ToolError("screenshot image host is not allowed")
        try:
            netguard.validate_url(image_url)
        except BlockedURL as e:
            raise ToolError(str(e))
        try:
            r = requests.get(image_url, timeout=self.cfg.http_timeout_s, stream=True, allow_redirects=False)
        except requests.RequestException:
            raise ToolError("screenshot image download failed")
        try:
            if r.status_code != 200:
                raise ToolError(f"screenshot image download returned HTTP {r.status_code}")
            if not str(r.headers.get("Content-Type", "")).lower().startswith("image/"):
                raise ToolError("screenshot download is not an image")
            data = bytearray()
            for chunk in r.iter_content(64 * 1024):
                data += chunk
                if len(data) > self.cfg.max_screenshot_bytes:
                    raise ToolError("screenshot exceeds size limit")
        finally:
            close = getattr(r, "close", None)
            if close:
                close()
        if not _is_image(bytes(data[:12])):
            raise ToolError("screenshot download is not a PNG/JPEG/WebP image")
        with open(path, "wb") as f:
            f.write(data)
        return len(data)

    def _analyze_screenshot_with_gpt(self, image_path: str) -> str:
        def work(h):
            out = SMSPhishingDetector._analyze_screenshot_with_gpt(self, image_path)
            if not out or out == "non":
                raise self._llm_fail("vision model call failed")
            h.ok("screenshot described by the vision model")
            h.evidence_text = out
            h.data = {"description": short(out, 600)}
            return out
        return self._run("screenshot_description", "llm-vision", "screenshot_description", work, fallback="non")

    # ---- brand search ----------------------------------------------------------------------
    def _search_brand_domains(self, brands: List[str]) -> Dict:
        def work(h):
            if not self.cfg.has_google:
                h.skip("skipped (no key): no Google API key/search engine ID; brand domains not looked up "
                       "(deviation from paper)")
                return {i: {"brand_name": b, "brand_domain": []} for i, b in enumerate(brands)}
            self._brand_errors = []
            out = SMSPhishingDetector._search_brand_domains(self, brands)
            n = sum(len(v["brand_domain"]) for v in out.values())
            if self._brand_errors and n == 0:
                raise ToolError("Google search failed")
            h.data = {"results": [{"brand": str(v["brand_name"]),
                                   "top_domains": [_host(link) for link in v["brand_domain"]]}
                                  for v in out.values()]}
            h.ok(f"{len(brands)} brand(s) searched, {n} result link(s)")
            return out
        return self._run("brand_search", "google-custom-search", "brand_search", work,
                         fallback=lambda: {i: {"brand_name": b, "brand_domain": []} for i, b in enumerate(brands)})

    def _google_search_brand(self, google_cloud_API: str, search_engine_id: str, brand_name: str) -> List[str]:
        # Same request/params as main.py; additionally records failures and enforces a timeout.
        try:
            r = requests.get("https://www.googleapis.com/customsearch/v1",
                             params={"key": google_cloud_API, "cx": search_engine_id, "q": brand_name, "num": 5},
                             timeout=self.cfg.http_timeout_s)
            r.raise_for_status()
            return [item["link"] for item in r.json().get("items", [])]
        except Exception as e:  # noqa: BLE001
            self._brand_errors.append(type(e).__name__)
            return []

    # ---- final LLM steps -------------------------------------------------------------------
    def _perform_final_detection(self, prompt: str) -> Dict:
        def work(h):
            res = SMSPhishingDetector._perform_final_detection(self, prompt)
            fallback = (isinstance(res, dict) and res.get("brief_reason") == "Analysis failed"
                        and res.get("advice") == "Exercise caution")
            cat = res.get("category") if isinstance(res, dict) else None
            if isinstance(cat, str) and cat.strip().lower() in ("true", "false"):
                cat = cat.strip().lower() == "true"
                res["category"] = cat
            if fallback or not isinstance(cat, bool):
                raise self._llm_fail("model returned no valid decision")
            self.verdict_ok = True
            h.ok("model returned a decision" + (" with explanation" if res.get("brief_reason") else ""))
            return res
        self.verdict_ok = False
        return self._run("final_decision", "llm", "verdict", work,
                         fallback=lambda: {"category": True, "brief_reason": "Analysis failed",
                                           "advice": "Exercise caution"})

    def _generate_user_friendly_output(self, sms_message: str, detection_result: Dict) -> str:
        def work(h):
            out = SMSPhishingDetector._generate_user_friendly_output(self, sms_message, detection_result)
            if out == FRIENDLY_FAILED or not out:
                raise self._llm_fail("model did not return a user-friendly explanation")
            self.friendly_ok = True
            h.ok("user-friendly explanation generated")
            return out
        return self._run("user_explanation", "llm", None, work, fallback=FRIENDLY_FAILED)
