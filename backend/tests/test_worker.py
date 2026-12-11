"""Offline tests for the live worker. Mock LLM / HTTP / WHOIS / Chrome live ONLY in this file.
No network, no keys. Run: pytest tests/test_worker.py"""
import io
import json
import logging
import os
import socket
import subprocess
import threading
import time

import pytest
import requests
from fastapi.testclient import TestClient
from PIL import Image

import main as paper_main
import worker  # noqa: F401  (puts repo root on sys.path)
from worker import netguard
from worker.detector import WorkerDetector
from worker.runner import run_analysis
from worker.schema import AnalysisResult
from worker.server import RateLimiter, create_app
from worker.settings import Settings

TOKEN = "t" * 32
SMS_OK = "Your order has shipped. Track at https://example.com/track/123 Thanks, Example Shop"
PUBLIC_IP = "93.184.216.34"


def make_cfg(**kw) -> Settings:
    base = dict(llm_base_url="https://llm.test/v1", llm_model="test-vision-model", llm_api_key="k",
                jina_api_key="", google_api_key="", google_cx="", worker_token=TOKEN,
                whois_timeout_s=1, http_timeout_s=2, analysis_deadline_s=30, code_commit="testcommit",
                crawler_script="crawler_safe.js", screenshot_provider="puppeteer")
    base.update(kw)
    return Settings(**base)


# ---------------------------------------------------------------- fakes
class FakeLLM:
    """Stands in for openai.OpenAI. Behaviour is chosen from the prompt, per test."""
    def __init__(self, extraction=None, detection=None, summary="Shop page.", vision="A shop page.",
                 friendly="This looks safe.", fail=()):
        self.extraction = extraction if extraction is not None else {
            "is_URL": True, "URLs": ["https://example.com/track/123"], "is_brand": True, "brands": ["Example Shop"]}
        self.detection = detection if detection is not None else {
            "brand_impersonated": "non", "URL": "https://example.com/track/123", "rationales": "SECRET-RATIONALE",
            "brief_reason": "Domain matches the shop.", "category": False, "advice": "No action needed."}
        self.summary, self.vision, self.friendly, self.fail = summary, vision, friendly, set(fail)
        self.calls = []
        self.chat = self
        self.completions = self

    def with_options(self, **kw):
        return self

    def create(self, messages, model, **kw):
        content = messages[0]["content"]
        if isinstance(content, list):
            kind, text = "vision", self.vision
        else:
            kind = ("extract" if content.startswith("Extract any URLs") else
                    "summary" if content.startswith("Please summarize") else
                    "detect" if content.startswith("I want you to act as a spam detector") else "friendly")
            text = {"extract": json.dumps(self.extraction), "summary": json.dumps({"summary": self.summary}),
                    "detect": json.dumps(self.detection), "friendly": self.friendly}[kind]
        self.calls.append(kind)
        if kind in self.fail:
            raise RuntimeError("boom")
        msg = type("M", (), {"content": text})
        return type("R", (), {"choices": [type("C", (), {"message": msg})]})


class Resp:
    def __init__(self, status=200, headers=None, text="", payload=None):
        self.status_code, self.headers, self.text, self._p = status, headers or {}, text, payload

    def json(self):
        return self._p

    def raise_for_status(self):
        if self.status_code >= 400:
            raise requests.HTTPError("bad")


def png_bytes():
    b = io.BytesIO()
    Image.new("RGB", (64, 64), "white").save(b, "PNG")
    return b.getvalue()


@pytest.fixture
def world(monkeypatch):
    """Offline world: public DNS for example.com only, fake HEAD/Jina/WHOIS/Chrome, fake LLM."""
    real_gai = socket.getaddrinfo

    def gai(host, port, *a, **k):
        if host in ("example.com", "evil.test"):
            return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (PUBLIC_IP, port or 443))]
        return real_gai(host, port, *a, **k)

    state = {"llm": FakeLLM(), "head": lambda url, **k: Resp(200), "jina": lambda: Resp(200, text="Welcome to Example Shop"),
             "google": lambda: Resp(200, payload={"items": [{"link": "https://example.com/"}]}),
             "whois": lambda d: '{"registrar": "Example Registrar", "creation_date": "1995-08-14 00:00:00"}',
             "chrome": "ok", "chrome_calls": 0}
    monkeypatch.setattr(socket, "getaddrinfo", gai)
    monkeypatch.setattr(requests, "head", lambda url, **k: state["head"](url, **k))

    def get(url, **k):
        r = state["google"]() if "googleapis" in url else state["jina"]()
        if isinstance(r, Exception):
            raise r
        return r
    monkeypatch.setattr(requests, "get", get)

    def fake_whois(domain):
        out = state["whois"](domain)
        if isinstance(out, Exception):
            raise out
        return out
    monkeypatch.setattr("whois.whois", fake_whois)
    monkeypatch.setattr(paper_main, "OpenAI", lambda **kw: state["llm"])

    def run(cmd, **k):
        state["chrome_calls"] += 1
        if cmd[0] != "node":
            raise AssertionError("unexpected subprocess")
        mode = state["chrome"]
        if mode == "timeout":
            raise subprocess.TimeoutExpired(cmd, 1)
        if mode == "blocked":
            return subprocess.CompletedProcess(cmd, 1, "", "SSRF_BLOCKED net::ERR_BLOCKED_BY_CLIENT")
        if mode == "fail":
            return subprocess.CompletedProcess(cmd, 1, "", "boom")
        with open(cmd[3], "wb") as f:
            f.write(png_bytes())
        return subprocess.CompletedProcess(cmd, 0, "ok", "")
    monkeypatch.setattr(subprocess, "run", run)
    return state


def names(res):
    return [s.name for s in res.steps]


def by_name(res, name):
    return next(s for s in res.steps if s.name == name)


# ---------------------------------------------------------------- pipeline + schema
def test_happy_path_real_steps_and_schema(world):
    cfg = make_cfg(google_api_key="g", google_cx="cx", jina_api_key="j")
    res, shots = run_analysis(SMS_OK, cfg)
    AnalysisResult.model_validate(res.model_dump())
    assert res.status == "ok" and res.verdict.label == "legitimate" and res.verdict.is_malicious is False
    assert res.verdict.confidence is None  # never invented
    assert names(res) == ["extract_urls_brands", "redirect_chain", "page_text", "page_summary", "domain_info",
                          "screenshot_capture", "screenshot_description", "brand_search", "final_decision",
                          "user_explanation"]
    assert all(s.status == "ok" and isinstance(s.latency_ms, int) and s.latency_ms >= 0 for s in res.steps)
    ids = {e.id for e in res.evidence}
    assert len(ids) == len(res.evidence)
    assert all(i in ids for s in res.steps for i in s.evidence_ids)
    assert {e.kind for e in res.evidence} >= {"sms_extraction", "redirect_chain", "page_text", "domain_info",
                                               "screenshot", "brand_search", "verdict"}
    assert "Example Registrar" in by_name(res, "domain_info").summary
    dump = json.dumps(res.model_dump())
    assert "SECRET-RATIONALE" not in dump          # raw rationales are not exposed
    assert "k" * 5 not in dump and "testcommit" in dump
    assert any("NOT directly comparable" in d for d in res.metadata.deviations)
    assert res.metadata.endpoint_host == "llm.test" and res.metadata.model == "test-vision-model"
    assert list(shots) == ["screenshot_0.png"]


def test_prompts_and_pipeline_inherited_unchanged():
    own = set(WorkerDetector.__dict__)
    for m in ("_get_url_extraction_prompt", "_get_detection_prompt_template", "_get_user_friendly_prompt",
              "_build_detection_prompt", "detect_sms_phishing", "_analyze_urls", "_clean_json_response"):
        assert m not in own, f"{m} must be inherited from main.py"


def test_no_url_sms_skips_url_tools(world):
    world["llm"] = FakeLLM(extraction={"is_URL": False, "URLs": "non", "is_brand": False, "brands": "non"})
    res, _ = run_analysis("Hi, dinner at 7?", make_cfg())
    assert names(res) == ["extract_urls_brands", "final_decision", "user_explanation"]
    assert res.status == "ok"


def test_brand_search_skipped_without_key(world):
    res, _ = run_analysis(SMS_OK, make_cfg())
    s = by_name(res, "brand_search")
    assert s.status == "skipped" and "no key" in s.summary
    assert res.status == "degraded"
    assert any("Brand search skipped" in d for d in res.metadata.deviations)


# ---------------------------------------------------------------- tool failures
def test_jina_failure_marks_step_and_continues(world):
    world["jina"] = lambda: requests.ConnectionError("dead")
    res, _ = run_analysis(SMS_OK, make_cfg())
    assert by_name(res, "page_text").status == "failed"
    assert by_name(res, "final_decision").status == "ok"
    assert res.status == "degraded" and res.verdict.label == "legitimate"


def test_dead_link_and_timeout_in_redirect_chain(world):
    def head(url, **k):
        raise requests.exceptions.Timeout()
    world["head"] = head
    res, _ = run_analysis(SMS_OK, make_cfg())
    s = by_name(res, "redirect_chain")
    assert s.status == "failed" and "timeout" in s.summary
    assert by_name(res, "final_decision").status == "ok"


def test_whois_timeout(world):
    def slow(domain):
        time.sleep(2)
        return "x"
    world["whois"] = slow
    t0 = time.time()
    res, _ = run_analysis(SMS_OK, make_cfg(whois_timeout_s=0.3))
    assert by_name(res, "domain_info").status == "failed" and "timed out" in by_name(res, "domain_info").summary
    assert time.time() - t0 < 1.9


def test_whois_error(world):
    world["whois"] = RuntimeError("no match")
    res, _ = run_analysis(SMS_OK, make_cfg())
    assert by_name(res, "domain_info").status == "failed"


@pytest.mark.parametrize("mode,text", [("timeout", "timed out"), ("blocked", "SSRF"), ("fail", "could not load")])
def test_screenshot_failures(world, mode, text):
    world["chrome"] = mode
    res, shots = run_analysis(SMS_OK, make_cfg())
    assert by_name(res, "screenshot_capture").status == "failed"
    assert text in by_name(res, "screenshot_capture").summary
    assert "screenshot_description" not in names(res) and shots == {}
    assert res.verdict.label == "legitimate"


def test_vision_failure(world):
    world["llm"] = FakeLLM(fail={"vision"})
    res, _ = run_analysis(SMS_OK, make_cfg())
    assert by_name(res, "screenshot_description").status == "failed"
    assert res.verdict.label == "legitimate"


def test_invalid_model_decision_gives_no_label(world):
    world["llm"] = FakeLLM(detection={"rationales": "?", "brief_reason": "?"})  # no `category`
    res, _ = run_analysis(SMS_OK, make_cfg())
    assert res.status == "failed" and res.verdict.label is None and res.verdict.is_malicious is None
    assert by_name(res, "final_decision").status == "failed"


def test_llm_outage_does_not_become_a_phishing_label(world):
    world["llm"] = FakeLLM(fail={"detect"})  # original code would return category=True ("Analysis failed")
    res, _ = run_analysis(SMS_OK, make_cfg())
    assert res.verdict.label is None and res.status == "failed"


def test_string_category_normalized(world):
    world["llm"] = FakeLLM(detection={"category": "True", "brief_reason": "bad"})
    res, _ = run_analysis(SMS_OK, make_cfg())
    assert res.verdict.label == "phishing_or_spam"


def test_extraction_failure_aborts_with_steps(world):
    world["llm"] = FakeLLM(fail={"extract"})
    res, _ = run_analysis(SMS_OK, make_cfg())
    assert res.status == "failed" and res.error and names(res) == ["extract_urls_brands"]
    assert res.steps[0].status == "failed"


def test_malformed_extraction_is_normalized_not_invented(world):
    world["llm"] = FakeLLM(extraction={"is_URL": True, "URLs": "https://example.com/a", "is_brand": True, "brands": "non"})
    res, _ = run_analysis(SMS_OK, make_cfg())
    assert "redirect_chain" in names(res) and "brand_search" not in names(res)
    assert any("normalized" in d for d in res.metadata.deviations)


# ---------------------------------------------------------------- SSRF
@pytest.mark.parametrize("url", [
    "http://127.0.0.1/", "http://127.0.0.1:8080/x", "http://169.254.169.254/latest/meta-data/",
    "http://localhost/", "http://LOCALHOST./", "http://10.0.0.5/", "http://192.168.1.1/", "http://172.16.0.1/",
    "http://[::1]/", "http://[::ffff:127.0.0.1]/", "http://[fd00::1]/", "http://0.0.0.0/",
    "http://100.64.0.1/", "http://metadata.google.internal/", "http://printer.local/",
    "http://2130706433/", "http://0x7f.0.0.1/", "http://user:pw@example.com/",
    "file:///etc/passwd", "ftp://example.com/", "gopher://example.com/", "http://example.com:22/", "http:///x",
])
def test_ssrf_blocked(world, url):
    with pytest.raises(netguard.BlockedURL):
        netguard.validate_url(url)


def test_public_url_allowed(world):
    assert netguard.validate_url("https://example.com/a?b=1") == "https://example.com/a?b=1"


def test_dns_pointing_to_private_is_blocked(monkeypatch):
    monkeypatch.setattr(socket, "getaddrinfo",
                        lambda h, p, *a, **k: [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("10.1.2.3", p))])
    with pytest.raises(netguard.BlockedURL):
        netguard.validate_url("http://innocent-looking.test/")


def test_redirect_hop_to_metadata_is_blocked(world):
    hops = {"http://example.com/": Resp(302, {"Location": "http://169.254.169.254/latest/meta-data/"})}
    seen = []

    def head(url, **k):
        seen.append(url)
        assert k["allow_redirects"] is False
        return hops[url]
    world["head"] = head
    chain, err = netguard.follow_redirects("http://example.com/", {}, 2, 5)
    assert "SSRF" in err and chain == [("http://example.com/", 302)] and seen == ["http://example.com/"]


def test_redirect_limit(world):
    world["head"] = lambda url, **k: Resp(302, {"Location": "http://example.com/next"})
    chain, err = netguard.follow_redirects("http://example.com/", {}, 2, 3)
    assert "more than 3" in err and len(chain) == 4


def test_pipeline_never_touches_internal_urls(world):
    calls = []
    world["head"] = lambda url, **k: calls.append(url) or Resp(200)
    world["llm"] = FakeLLM(extraction={"is_URL": True, "URLs": ["http://127.0.0.1/admin", "169.254.169.254/latest"],
                                       "is_brand": False, "brands": "non"})
    res, shots = run_analysis("click http://127.0.0.1/admin", make_cfg())
    assert calls == [] and world["chrome_calls"] == 0 and shots == {}
    for n in ("redirect_chain", "page_text", "domain_info", "screenshot_capture"):
        assert {s.status for s in res.steps if s.name == n} == {"failed"}, n
        assert all("SSRF" in s.summary for s in res.steps if s.name == n)
    assert res.verdict.label == "legitimate"  # decision still produced from the model, tools reported as failed


def test_connect_guard_blocks_loopback():
    netguard.install_connect_guard()
    import urllib3.util.connection as u3c
    with pytest.raises(OSError, match="SSRF"):
        u3c.create_connection(("127.0.0.1", 9), 1)


# ---------------------------------------------------------------- server
def fake_analyze(sms, cfg):
    cfg2 = cfg
    res = AnalysisResult.model_validate({
        "status": "ok", "verdict": {"label": "legitimate", "is_malicious": False},
        "steps": [], "evidence": [],
        "metadata": {"run_id": "run123", "model": "m", "endpoint_host": "h", "code_commit": "c",
                     "timestamp_utc": "2026-01-01T00:00:00Z", "total_latency_ms": 1, "params": {}, "deviations": []}})
    return res, {"screenshot_0.png": b"\x89PNG"}


def client(cfg=None, fn=fake_analyze, **kw):
    kw.setdefault("legacy", True)
    return TestClient(create_app(cfg or make_cfg(), analyze_fn=fn, **kw))


H = {"Authorization": f"Bearer {TOKEN}"}


def test_server_requires_token_config():
    with pytest.raises(RuntimeError):
        create_app(make_cfg(worker_token=""))


def test_auth(world):
    c = client()
    assert c.post("/analyze", json={"text": "hi"}).status_code == 401
    assert c.post("/analyze", json={"text": "hi"}, headers={"Authorization": "Bearer wrong"}).status_code == 401
    assert c.post("/analyze", json={"text": "hi"}, headers=H).status_code == 200


def test_health_hides_details_without_token():
    c = client()
    assert c.get("/health").json() == {"status": "ok", "record_mode": False}
    d = c.get("/health", headers=H).json()
    assert d["model"] == "test-vision-model" and d["code_commit"] == "testcommit"
    assert "k" != d.get("llm_api_key")


def test_input_limits():
    c = client()
    assert c.post("/analyze", json={"text": ""}, headers=H).status_code == 422
    assert c.post("/analyze", json={"text": "x" * 1001}, headers=H).status_code in (413, 422)
    assert c.post("/analyze", content=b"x" * 9000, headers={**H, "content-type": "application/json"}).status_code == 413


def test_rate_limit():
    c = client(make_cfg(rate_limit_per_min=2))
    codes = [c.post("/analyze", json={"text": "hi"}, headers=H).status_code for _ in range(3)]
    assert codes == [200, 200, 429]


def test_rate_limiter_window():
    t = [0.0]
    rl = RateLimiter(1, clock=lambda: t[0])
    assert rl.allow() and not rl.allow()
    t[0] = 61
    assert rl.allow()


def test_one_concurrent_request():
    started, release = threading.Event(), threading.Event()

    def slow(sms, cfg):
        started.set()
        release.wait(5)
        return fake_analyze(sms, cfg)
    c = client(make_cfg(rate_limit_per_min=50), fn=slow)
    out = {}
    t = threading.Thread(target=lambda: out.setdefault("a", c.post("/analyze", json={"text": "one"}, headers=H)))
    t.start()
    assert started.wait(5)
    assert c.post("/analyze", json={"text": "two"}, headers=H).status_code == 429
    release.set()
    t.join(5)
    assert out["a"].status_code == 200
    assert c.post("/analyze", json={"text": "three"}, headers=H).status_code == 200  # lock released


def test_failed_analysis_is_502_with_body(world):
    world["llm"] = FakeLLM(detection={})
    c = client(fn=run_analysis)
    r = c.post("/analyze", json={"text": SMS_OK}, headers=H)
    assert r.status_code == 502 and r.json()["verdict"]["label"] is None and r.json()["steps"]


def test_sms_not_logged(caplog):
    def boom(sms, cfg):
        raise ValueError("contains " + sms)
    caplog.set_level(logging.DEBUG)
    c = client(fn=boom)
    assert c.post("/analyze", json={"text": "TOP-SECRET-SMS-TEXT"}, headers=H).status_code == 500
    assert "TOP-SECRET-SMS-TEXT" not in caplog.text


@pytest.fixture
def tmp_path():
    """Own temp dir (the shared pytest basetemp is not always writable on Windows)."""
    import pathlib, shutil, tempfile
    d = tempfile.mkdtemp(prefix="smishx_test_")
    yield pathlib.Path(d)
    shutil.rmtree(d, ignore_errors=True)


def test_record_mode(tmp_path):
    c = client(make_cfg(record_mode=True), record_dir=str(tmp_path))
    r = c.post("/analyze", json={"text": "synthetic sms"}, headers=H)
    rid = r.json()["metadata"]["run_id"]
    assert c.post(f"/runs/{rid}/approve", json={}, headers={}).status_code == 401
    a = c.post(f"/runs/{rid}/approve", json={"approve_screenshots": False}, headers=H)
    assert a.status_code == 200 and a.json()["screenshots"] == []
    doc = json.loads((tmp_path / f"{rid}.json").read_text(encoding="utf-8"))
    assert doc["sms"] == "synthetic sms" and doc["approved_by_user"] and doc["result"]["verdict"]["label"] == "legitimate"
    assert [p.name for p in tmp_path.iterdir()] == [f"{rid}.json"]  # no image without explicit approval
    assert c.post(f"/runs/{rid}/approve", json={}, headers=H).status_code == 404  # single use

    rid2 = c.post("/analyze", json={"text": "again"}, headers=H).json()["metadata"]["run_id"]
    a2 = c.post(f"/runs/{rid2}/approve", json={"approve_screenshots": True}, headers=H).json()
    assert a2["screenshots"] == [f"{rid2}_screenshot_0.png"] and (tmp_path / a2["screenshots"][0]).exists()


def test_record_endpoint_absent_by_default(tmp_path):
    c = client(record_dir=str(tmp_path))
    assert c.post("/runs/x/approve", json={}, headers=H).status_code == 404
    assert list(tmp_path.iterdir()) == []


def test_no_hardcoded_secrets():
    """Files that git would commit (or the Docker image would copy) must not contain keys.
    Git-ignored files such as worker/.env are local secrets by design and are skipped. On failure
    only the file name is reported, never the matching text."""
    import re
    import subprocess
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    pat = re.compile(r"(sk-[A-Za-z0-9]{16,}|sk-or-v1-[0-9a-f]{20,}|AIza[0-9A-Za-z_\-]{35}|jina_[0-9a-f]{20,}"
                     r"|gsk_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|ghp_[A-Za-z0-9]{20,})")
    paths = []
    for top in ("worker", "deploy", "docs", "tests"):
        for d, _, files in os.walk(os.path.join(root, top)):
            if "node_modules" in d or "__pycache__" in d:
                continue
            paths += [os.path.join(d, f) for f in files
                      if f.endswith((".py", ".js", ".env", ".md", ".yml", ".yaml", ".json", ".sh", ".example"))
                      or f.startswith((".env", "env.")) or f == "Dockerfile"]
    ignored = set()
    try:
        out = subprocess.run(["git", "check-ignore", "--stdin"], cwd=root, input="\n".join(paths),
                             capture_output=True, text=True, timeout=20).stdout
        ignored = set(out.split("\n"))
    except (OSError, subprocess.SubprocessError):
        pass
    leaked = []
    for path in paths:
        if path in ignored or path.endswith("package-lock.json"):
            continue
        with open(path, encoding="utf-8", errors="ignore") as fh:
            if pat.search(fh.read()):
                leaked.append(os.path.relpath(path, root))
    assert leaked == [], f"possible API keys in: {leaked}"


def test_dead_host_is_not_labelled_ssrf(monkeypatch):
    def nx(*a, **k):
        raise socket.gaierror("nx")
    monkeypatch.setattr(socket, "getaddrinfo", nx)
    with pytest.raises(netguard.BlockedURL, match="does not resolve") as e:
        netguard.validate_url("http://dead-link.invalid/")
    assert "SSRF" not in str(e.value)


def test_llm_provider_errors_are_visible_and_calls_counted(world):
    world["llm"] = FakeLLM(fail={"detect"})  # main.py swallows this error
    res, _ = run_analysis(SMS_OK, make_cfg())
    assert "LLM provider error: RuntimeError" in by_name(res, "final_decision").summary
    assert res.metadata.llm_errors == ["RuntimeError"]
    assert res.metadata.llm_calls >= 5


def test_llm_calls_counted_on_happy_path(world):
    res, _ = run_analysis(SMS_OK, make_cfg())
    assert res.metadata.llm_calls == 5 and res.metadata.llm_errors == []


@pytest.mark.parametrize("urls,brands,n_urls,n_brands", [
    (["non"], ["non"], 0, 0),                          # Qwen3.5 4B: "no value" inside a list
    (["None", " "], [], 0, 0),
    (["https://example.org/pay-fee", "non"], ["Example Post", "N/A"], 1, 1),
])
def test_placeholder_items_are_not_urls(world, urls, brands, n_urls, n_brands):
    world["llm"] = FakeLLM(extraction={"is_URL": True, "URLs": urls, "is_brand": True, "brands": brands})
    res, _ = run_analysis(SMS_OK, make_cfg(url_fallback=False))   # isolate placeholder handling
    ext = next(s for s in res.steps if s.name == "extract_urls_brands")
    assert ext.summary.startswith(f"{n_urls} URL(s), {n_brands} brand(s)")
    url_steps = [s for s in res.steps if s.name == "redirect_chain"]
    assert len(url_steps) == n_urls                    # "non" never reaches the URL tools


# ---------------------------------------------------------------- link fallback (not in the paper)
from worker.detector import urls_in_text


@pytest.mark.parametrize("text,expected", [
    ("Pay now: https://example.org/pay-fee.", ["https://example.org/pay-fee"]),
    ("see www.example.com/a, and http://example.net!", ["www.example.com/a", "http://example.net"]),
    ("(https://example.org/x) and HTTPS://EXAMPLE.ORG/x/", ["https://example.org/x"]),
    ("no link here, just example dot com", []),
    ("<a href='https://example.org/p'>tap</a>", ["https://example.org/p"]),
])
def test_urls_in_text(text, expected):
    assert urls_in_text(text) == expected


SMS_LINK = "Example Post: unpaid $1.99 fee. Pay now to avoid return: https://example.org/pay-fee"


def test_missed_link_is_added_and_marked(world):
    world["llm"] = FakeLLM(extraction={"is_URL": False, "URLs": "non", "is_brand": False, "brands": "non"})
    res, _ = run_analysis(SMS_LINK, make_cfg())
    ext = next(s for s in res.steps if s.name == "extract_urls_brands")
    assert ext.summary.startswith("1 URL(s)") and "taken from the SMS text" in ext.summary
    assert [s.name for s in res.steps if s.name == "redirect_chain"] == ["redirect_chain"]
    assert any("Backend fallback" in d for d in res.metadata.deviations)
    ev = next(e for e in res.evidence if e.kind == "sms_extraction")
    assert ev.data["urls_added_by_backend"] == ["https://example.org/pay-fee"]
    assert res.metadata.params["url_fallback"] is True


def test_fallback_does_not_duplicate_or_exceed_cap(world):
    world["llm"] = FakeLLM(extraction={"is_URL": True, "URLs": ["example.org/pay-fee"], "is_brand": False,
                                       "brands": "non"})
    res, _ = run_analysis(SMS_LINK, make_cfg())
    assert not any("Backend fallback" in d for d in res.metadata.deviations)
    many = "a https://a.example/1 b https://b.example/2 c https://c.example/3 d https://d.example/4"
    world["llm"] = FakeLLM(extraction={"is_URL": False, "URLs": "non", "is_brand": False, "brands": "non"})
    res, _ = run_analysis(many, make_cfg(max_urls=3))
    assert len([s for s in res.steps if s.name == "redirect_chain"]) == 3


def test_fallback_can_be_turned_off(world):
    world["llm"] = FakeLLM(extraction={"is_URL": False, "URLs": "non", "is_brand": False, "brands": "non"})
    res, _ = run_analysis(SMS_LINK, make_cfg(url_fallback=False))
    assert not [s for s in res.steps if s.name == "redirect_chain"]
    assert not any("Backend fallback" in d for d in res.metadata.deviations)


def test_no_link_no_fallback(world):
    world["llm"] = FakeLLM(extraction={"is_URL": False, "URLs": "non", "is_brand": False, "brands": "non"})
    res, _ = run_analysis("Hi, are we still on for dinner at 7 tonight?", make_cfg())
    assert not [s for s in res.steps if s.name == "redirect_chain"]
