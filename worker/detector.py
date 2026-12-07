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

    # ---- helpers ------------------------------------------------------------------------
    def _wrap_llm(self):
        """Observe LLM calls without changing them: main.py swallows provider errors, so without
        this a quota error (HTTP 429) is indistinguishable from a model that answered badly."""
        real_create = self.openai_client.chat.completions.create

        def create(*args, **kwargs):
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
            urls = r["URLs"] if isinstance(r["URLs"], list) else []
            brands = r["brands"] if isinstance(r["brands"], list) else []
            note = " (malformed model output normalized)" if self.extraction_normalized else ""
            h.ok(f"{len(urls)} URL(s), {len(brands)} brand(s) extracted{note}")
            if brands:
                h.evidence_text = f"{len(urls)} URL(s); brands: {', '.join(map(str, brands))[:150]}{note}"
            return r
        return self._run("extract_urls_brands", "llm", "sms_extraction", work)

    def _normalize_extraction(self, r: Dict) -> Dict:
        """Structural guards only (types/caps); never invents a URL or brand."""
        urls, brands = r.get("URLs"), r.get("brands")
        if isinstance(urls, str) and urls.strip().lower() != "non":
            r["URLs"], self.extraction_normalized = [urls.strip()], True
        if isinstance(r["URLs"], list):
            clean = [u.strip() for u in r["URLs"] if isinstance(u, str) and u.strip()]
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
            r["brands"] = [b for b in r["brands"] if isinstance(b, str) and b.strip()]
        if not isinstance(r["brands"], list) or not r["brands"]:
            if r.get("is_brand"):
                self.extraction_normalized = True
            r["is_brand"] = False
        return r

    # ---- step 2: URL tools ---------------------------------------------------------------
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
            reg = re.search(r'"registrar":\s*"([^"]{1,80})"', out)
            created = re.search(r'"creation_date":\s*(?:\[\s*)?"?(\d{4}-\d{2}-\d{2})', out)
            bits = [f"registrar: {reg.group(1)}" if reg else None,
                    f"created: {created.group(1)}" if created else None]
            h.ok("WHOIS record retrieved" + ("; " + ", ".join(b for b in bits if b) if any(bits) else ""))
            return out
        return self._run("domain_info", "python-whois", "domain_info", work, fallback="non")

    # ---- screenshot ------------------------------------------------------------------------
    def _take_screenshot(self, url: str, screenshot_path: str):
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
            h.ok(f"page screenshot captured ({size // 1024} KB)")
        return self._run("screenshot_capture", "puppeteer", "screenshot", work)  # raise -> original catches

    def _analyze_screenshot_with_gpt(self, image_path: str) -> str:
        def work(h):
            out = SMSPhishingDetector._analyze_screenshot_with_gpt(self, image_path)
            if not out or out == "non":
                raise self._llm_fail("vision model call failed")
            h.ok("screenshot described by the vision model")
            h.evidence_text = out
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
