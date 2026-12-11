"""Offline tests for the model registry (B1) and Jina screenshots (B2). No network, no keys."""
import textwrap

import pytest
import requests

import worker  # noqa: F401  (puts repo root on sys.path)
from worker.registry import DEFAULT_PATH, RegistryError, load_registry
from worker.runner import run_analysis
from worker.settings import settings_for_model

from tests.test_worker import SMS_OK, FakeLLM, Resp, by_name, make_cfg, names, png_bytes, world  # noqa: F401

JINA_IMG = "https://storage.googleapis.com/jina-shots/abc.png"


# ---------------------------------------------------------------- registry
def write(tmp_path, body):
    p = tmp_path / "models.yaml"
    p.write_text(textwrap.dedent(body), encoding="utf-8")
    return str(p)


BASE = """
default_model: a
models:
  - id: a
    display_name: A
    provider: groq
    kind: api
    base_url: https://api.example/v1
    model: m-a
    api_key_env: A_KEY
  - id: local
    display_name: L
    provider: ollama
    kind: local
    base_url: http://ollama:11434/v1
    base_url_env: OLLAMA_BASE_URL
    model: q:4b
    api_key_env: null
    vision: false
    json_mode: false
    deadline_s: 900
    extra_body: {think: false}
"""


def test_shipped_registry_is_valid(monkeypatch):
    monkeypatch.delenv("DEFAULT_MODEL", raising=False)
    reg = load_registry(DEFAULT_PATH)
    assert reg.default_model in reg.models
    assert {"qwen3.5-4b", "qwen3-vl-8b", "gemma3-12b", "groq-gpt-oss-20b"} <= set(reg.models)
    assert reg.get("qwen3.5-4b").kind == "local" and reg.get("qwen3-vl-8b").kind == "local"
    small = reg.get("gemma3-4b")                         # local, vision, no benchmark claimed
    assert small.kind == "local" and small.model == "gemma3:4b" and small.vision and small.benchmark is None
    g = reg.get("gemma3-12b")                            # served exactly as benchmarked
    assert (g.kind, g.model, g.benchmark["same_setup_as_served"]) == ("local", "gemma3:12b", True)
    assert reg.get("groq-gpt-oss-20b").vision is False and reg.get("groq-gpt-oss-20b").json_mode is False
    assert sum(m.kind == "local" for m in reg.enabled()) == 4
    # every benchmark shown on the web is for the setup that is actually served
    assert all(m.benchmark["same_setup_as_served"] for m in reg.enabled() if m.benchmark)


def test_registry_fields_and_env(tmp_path, monkeypatch):
    monkeypatch.delenv("DEFAULT_MODEL", raising=False)
    reg = load_registry(write(tmp_path, BASE))
    a, loc = reg.get("a"), reg.get("local")
    env = {"A_KEY": "secret", "OLLAMA_BASE_URL": "http://10.0.0.5:11434/v1"}
    assert a.api_key(env) == "secret" and a.unavailable_reason(env) is None
    assert a.unavailable_reason({}) == "not configured: missing API key"
    assert a.api_key({"A_KEY": "your_key_here"}) == ""
    assert loc.resolved_base_url(env) == "http://10.0.0.5:11434/v1"
    assert loc.resolved_base_url({}) == "http://ollama:11434/v1"
    assert loc.unavailable_reason({}) is None            # local models need no key
    cfg = settings_for_model(make_cfg(), loc, env)
    assert (cfg.llm_model, cfg.llm_vision, cfg.llm_json_mode, cfg.analysis_deadline_s) == ("q:4b", False, False, 900)
    assert cfg.llm_extra_body == {"think": False} and cfg.endpoint_host == "10.0.0.5"


@pytest.mark.parametrize("edit,msg", [
    (lambda s: s.replace("default_model: a", "default_model: nope"), "default_model"),
    (lambda s: s.replace("    kind: api\n", "    kind: cloud\n"), "kind"),
    (lambda s: s.replace("    api_key_env: A_KEY\n", ""), "api_key_env"),
    (lambda s: s.replace("id: local", "id: a"), "duplicate"),
    (lambda s: s.replace("    vision: false\n", "    vision: 'no'\n"), "vision"),
    (lambda s: s.replace("    deadline_s: 900\n", "    deadline_s: 0\n"), "deadline_s"),
    (lambda s: s.replace("    model: m-a\n", "    model: m-a\n    api_key: sk-123\n"), "unknown field"),
])
def test_registry_rejects_bad_files(tmp_path, monkeypatch, edit, msg):
    monkeypatch.delenv("DEFAULT_MODEL", raising=False)
    with pytest.raises(RegistryError, match=msg):
        load_registry(write(tmp_path, edit(BASE)))


def test_shipped_registry_has_no_keys():
    text = open(DEFAULT_PATH, encoding="utf-8").read()
    for marker in ("sk-", "gsk_", "AIza", "ghp_", "github_pat_"):
        assert marker not in text


# ---------------------------------------------------------------- per-model transport options
class RecordingLLM(FakeLLM):
    def __init__(self, **kw):
        super().__init__(**kw)
        self.kwargs = []

    def create(self, messages, model, **kw):
        self.kwargs.append(kw)
        return super().create(messages, model, **kw)


def test_json_mode_off_and_extra_body_are_applied(world):
    world["llm"] = llm = RecordingLLM()
    world["jina"] = lambda: Resp(200, text="Welcome to Example Shop")
    run_analysis(SMS_OK, make_cfg(llm_json_mode=False, llm_extra_body={"think": False}, llm_vision=False))
    assert llm.kwargs and all("response_format" not in k for k in llm.kwargs)
    assert all(k["extra_body"] == {"think": False} for k in llm.kwargs)


def test_json_mode_on_by_default(world):
    world["llm"] = llm = RecordingLLM()
    run_analysis(SMS_OK, make_cfg())
    assert any("response_format" in k for k in llm.kwargs)
    assert all("extra_body" not in k for k in llm.kwargs)


def test_model_without_vision_skips_screenshots(world):
    res, shots = run_analysis(SMS_OK, make_cfg(llm_vision=False))
    assert by_name(res, "screenshot_capture").status == "skipped"
    assert by_name(res, "screenshot_description").status == "skipped"
    assert world["chrome_calls"] == 0 and shots == {}
    assert "vision" not in world["llm"].calls
    assert res.verdict.label == "legitimate"
    assert any("no image input" in d for d in res.metadata.deviations)


# ---------------------------------------------------------------- Jina screenshots
class ImgResp(Resp):
    def __init__(self, status=200, body=b"", ctype="image/png"):
        super().__init__(status, {"Content-Type": ctype})
        self.body = body

    def iter_content(self, n):
        for i in range(0, len(self.body), n):
            yield self.body[i:i + n]


@pytest.fixture
def jina(world, monkeypatch):
    """Route requests.get: r.jina.ai (screenshot JSON or page text), the image host, Google."""
    import socket
    real_gai = socket.getaddrinfo

    def gai(host, port, *a, **k):
        if host in ("example.com", "evil.test", "storage.googleapis.com", "evil-images.test"):
            return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("93.184.216.34", port or 443))]
        return real_gai(host, port, *a, **k)
    monkeypatch.setattr(socket, "getaddrinfo", gai)

    st = {"shot": lambda: Resp(200, payload={"data": {"screenshotUrl": JINA_IMG}}),
          "img": lambda url: ImgResp(200, png_bytes()), "img_urls": [], "shot_calls": 0}

    def get(url, headers=None, **k):
        if url.startswith("https://r.jina.ai/") and (headers or {}).get("X-Return-Format") == "screenshot":
            st["shot_calls"] += 1
            r = st["shot"]()
        elif url.startswith("https://r.jina.ai/"):
            r = world["jina"]()
        elif "googleapis.com/customsearch" in url:
            r = world["google"]()
        else:
            st["img_urls"].append(url)
            r = st["img"](url)
        if isinstance(r, Exception):
            raise r
        return r
    monkeypatch.setattr(requests, "get", get)
    return st


def jcfg(**kw):
    return make_cfg(screenshot_provider="jina", **kw)


def test_jina_screenshot_happy_path(world, jina):
    res, shots = run_analysis(SMS_OK, jcfg())
    cap = by_name(res, "screenshot_capture")
    assert cap.status == "ok" and cap.source == "jina-reader" and "Jina" in cap.summary
    assert by_name(res, "screenshot_description").status == "ok"
    assert world["chrome_calls"] == 0                     # no local browser
    assert jina["img_urls"] == [JINA_IMG]                 # image fetched from Jina's host only
    assert list(shots) == ["screenshot_0.png"]
    assert any("Jina Reader" in d for d in res.metadata.deviations)
    assert res.metadata.params["screenshot_provider"] == "jina"


def test_jina_screenshot_url_in_plain_text(world, jina):
    jina["shot"] = lambda: Resp(200, text=f"Screenshot: {JINA_IMG}\n")
    res, _ = run_analysis(SMS_OK, jcfg())
    assert by_name(res, "screenshot_capture").status == "ok"


@pytest.mark.parametrize("shot,img,text", [
    (lambda: requests.Timeout(), None, "timed out"),
    (lambda: Resp(429), None, "rate limit"),
    (lambda: Resp(500), None, "HTTP 500"),
    (lambda: Resp(200, payload={"data": {}}), None, "no screenshot"),
    (lambda: Resp(200, payload={"data": {"screenshotUrl": "https://evil-images.test/x.png"}}), None, "not allowed"),
    (lambda: Resp(200, payload={"data": {"screenshotUrl": "http://storage.googleapis.com/x.png"}}), None, "not allowed"),
    (None, lambda url: ImgResp(302), "HTTP 302"),
    (None, lambda url: ImgResp(200, b"<html>", "text/html"), "not an image"),
    (None, lambda url: ImgResp(200, b"GIF89a....", "image/gif"), "PNG/JPEG/WebP"),
    (None, lambda url: ImgResp(200, b"\x89PNG\r\n\x1a\n" + b"0" * (9 * 1024 * 1024)), "size limit"),
])
def test_jina_screenshot_failures_continue(world, jina, shot, img, text):
    if shot:
        jina["shot"] = shot
    if img:
        jina["img"] = img
    res, shots = run_analysis(SMS_OK, jcfg())
    cap = by_name(res, "screenshot_capture")
    assert cap.status == "failed" and text in cap.summary
    assert "screenshot_description" not in names(res) and shots == {}
    assert res.verdict.label == "legitimate"              # pipeline continues, as in main.py


def test_jina_screenshot_never_for_internal_urls(world, jina):
    world["llm"] = FakeLLM(extraction={"is_URL": True, "URLs": ["http://169.254.169.254/latest"],
                                       "is_brand": False, "brands": "non"})
    res, _ = run_analysis("check http://169.254.169.254/latest", jcfg())
    assert jina["shot_calls"] == 0
    assert by_name(res, "screenshot_capture").status == "failed"


def test_jina_key_sent_only_to_jina(world, jina, monkeypatch):
    seen = []
    inner = requests.get

    def spy(url, headers=None, **k):
        seen.append((url, dict(headers or {})))
        return inner(url, headers=headers, **k)
    monkeypatch.setattr(requests, "get", spy)
    run_analysis(SMS_OK, jcfg(jina_api_key="jina_secret"))
    for url, h in seen:
        if h.get("Authorization"):
            assert url.startswith("https://r.jina.ai/")
    assert any(u == JINA_IMG and "Authorization" not in h for u, h in seen)


@pytest.mark.parametrize("value", [0, -5, "50", 1.5, True])
def test_requests_per_day_validated(tmp_path, value):
    import yaml
    from worker.registry import RegistryError, load_registry
    raw = {"default_model": "a", "models": [{"id": "a", "display_name": "A", "provider": "p", "kind": "api",
                                             "base_url": "https://a.test/v1", "model": "m", "api_key_env": "K",
                                             "requests_per_day": value}]}
    f = tmp_path / "m.yaml"
    f.write_text(yaml.safe_dump(raw))
    with pytest.raises(RegistryError, match="requests_per_day"):
        load_registry(str(f))


def test_call_timeout_per_model(monkeypatch):
    from worker.settings import settings_for_model
    monkeypatch.delenv("DEFAULT_MODEL", raising=False)
    reg = load_registry(DEFAULT_PATH)
    cfg = make_cfg(llm_timeout_s=60)
    assert settings_for_model(cfg, reg.get("qwen3.5-4b"), {}).llm_timeout_s == 600
    assert settings_for_model(cfg, reg.get("groq-gpt-oss-20b"), {"GROQ_API_KEY": "k"}).llm_timeout_s == 60
    for m in reg.enabled():
        if m.kind == "local":
            assert m.call_timeout_s and m.call_timeout_s < m.deadline_s
