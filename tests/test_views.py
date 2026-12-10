"""Offline tests for the v1 views (B4) and the golden JSON examples in docs/golden/.

The golden files are produced by the real pipeline + job manager + views, with fake LLM/HTTP/WHOIS
(synthetic SMS only). Regenerate after an intended change:  UPDATE_GOLDEN=1 pytest tests/test_views.py
"""
import json
import os
import threading
import time
from datetime import date

import pytest

import worker  # noqa: F401
from worker.jobs import JobError, JobManager, Limits
from worker.registry import DEFAULT_PATH, ModelSpec, Registry, load_registry
from worker.runner import run_analysis
from worker.views import (Accepted, Analysis, CancelAccepted, Engine, ErrorBody, Models, accepted_view,
                          analysis_view, engine_view, error_body, models_view, plain)

from tests.test_jobs import Clock
from tests.test_registry_and_jina import jina  # noqa: F401
from tests.test_worker import FakeLLM, Resp, make_cfg, world  # noqa: F401

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GOLDEN = os.path.join(ROOT, "docs", "golden")
UPDATE = os.getenv("UPDATE_GOLDEN") == "1"
COMMIT = "1261e6a0b2c3"
TODAY = date(2026, 12, 9)
ENV = {"API_KEY": "k"}

SMS_PHISH = ("USPS: Your package is on hold because the delivery address is incomplete. "
             "Update it within 24 hours: https://evil.test/usps-redelivery")   # synthetic
SMS_SHOP = "Your order has shipped. Track at https://example.com/track/123 Thanks, Example Shop"  # synthetic

PHISH_EXTRACT = {"is_URL": True, "URLs": ["https://evil.test/usps-redelivery"], "is_brand": True, "brands": ["USPS"]}
PHISH_DECISION = {
    "brand_impersonated": "USPS", "URL": "https://evil.test/usps-redelivery",
    "rationales": ("The message claims to come from USPS but links to evil.test, which is not a USPS domain. "
                   "The domain was registered 3 days ago and the page asks for a card payment to release a parcel. "
                   "The message uses urgency (24 hours)."),
    "brief_reason": "Link goes to a 3-day-old domain unrelated to USPS that asks for card details.",
    "category": True, "advice": "Do not click the link or enter any information. Check deliveries on usps.com."}
PHISH_FRIENDLY = ("This text message is very likely a scam. It pretends to be from USPS and pushes you to act within "
                  "24 hours, but the link leads to a brand-new website that is not USPS and asks for your card details. "
                  "Do not tap the link; if you expect a parcel, check it on the official USPS website or app.")


def registry():
    m = ModelSpec(id="gemini-3.5-flash", display_name="Gemini 3.5 Flash", provider="google-ai-studio", kind="api",
                  base_url="https://generativelanguage.googleapis.com/v1beta/openai/", model="gemini-3.5-flash",
                  api_key_env="API_KEY", deadline_s=300)
    return Registry(default_model=m.id, models={m.id: m})


def mgr(clock, **kw):
    cfg = make_cfg(code_commit=COMMIT, screenshot_provider="jina", **kw)
    return JobManager(cfg, registry(), Limits(), run_fn=run_analysis, clock=clock, env=ENV)


def wait(m, job, pred, timeout=5):
    end = time.time() + timeout
    while time.time() < end:
        if pred(m.get(job.id, "client-demo")):
            return
        time.sleep(0.01)
    raise AssertionError("timeout")


def done(j):
    return j.status in ("completed", "partial", "error")


# ------------------------------------------------------------------ golden normalisation
LAT = {"extract_urls_brands": 820, "redirect_chain": 410, "page_text": 1350, "page_summary": 1900,
       "domain_info": 640, "screenshot_capture": 4200, "screenshot_description": 2600, "brand_search": 380,
       "final_decision": 3100, "user_explanation": 1500}


def normalize(d, analysis_id):
    d = json.loads(json.dumps(d))
    d["analysis_id"] = analysis_id
    for s in d.get("execution_trace", []):
        s["latency_ms"] = LAT[s["name"]]
    if d.get("latency_ms") is not None:
        d["latency_ms"] = sum(s["latency_ms"] for s in d["execution_trace"]) + 150
    if d.get("provenance"):
        d["provenance"]["run_at"] = d["updated_at"]
    for e in d.get("evidence", []):
        if e["kind"] == "domain_info" and e["data"] and e["data"].get("creation_date"):
            y, mth, day = map(int, e["data"]["creation_date"].split("-"))
            e["data"]["age_days"] = (TODAY - date(y, mth, day)).days
    return d


def check_golden(name, payload, model):
    model.model_validate(payload)                        # the example always matches the schema
    if model is Analysis:                                # every evidence reference points to real evidence
        ids = {e["id"] for e in payload["evidence"]}
        refs = [i for s in payload["execution_trace"] for i in s["evidence_ids"]]
        refs += (payload.get("explanation") or {}).get("evidence_ids", [])
        assert set(refs) <= ids, (name, set(refs) - ids)
        assert [e["id"] for e in payload["evidence"]] == [f"ev_{n}" for n in range(1, len(ids) + 1)]
    path = os.path.join(GOLDEN, name)
    if UPDATE:
        os.makedirs(GOLDEN, exist_ok=True)
        with open(path, "w", encoding="utf-8") as f:
            json.dump(payload, f, ensure_ascii=False, indent=2)
            f.write("\n")
    with open(path, encoding="utf-8") as f:
        assert json.load(f) == payload, f"{name} is out of date: run UPDATE_GOLDEN=1 pytest tests/test_views.py"


# ------------------------------------------------------------------ cases
def setup_phish(world, jina):
    world["llm"] = FakeLLM(extraction=PHISH_EXTRACT, detection=PHISH_DECISION, friendly=PHISH_FRIENDLY,
                           summary="Parcel redelivery page styled like USPS that asks for name, address and a "
                                   "card payment of $1.99 to release the package.",
                           vision="A page with a USPS-like logo, a 'Redelivery fee $1.99' banner and a card "
                                  "payment form. No real USPS navigation links.")
    world["jina"] = lambda: Resp(200, text="Title: USPS - Redelivery\n\nURL Source: https://evil.test/usps-redelivery\n\n"
                                           "Markdown Content:\nYour parcel is on hold. Pay $1.99 ...")
    world["whois"] = lambda d: json.dumps({"registrar": "Example Registrar, Inc.", "creation_date": "2026-12-06 08:00:00",
                                           "expiration_date": "2027-12-06 08:00:00"})
    world["google"] = lambda: Resp(200, payload={"items": [{"link": "https://www.usps.com/"},
                                                           {"link": "https://tools.usps.com/go/TrackConfirmAction"},
                                                           {"link": "https://en.wikipedia.org/wiki/USPS"}]})
    world["head"] = lambda url, **k: Resp(200)


def test_golden_completed(world, jina):
    setup_phish(world, jina)
    clock = Clock()
    m = mgr(clock, google_api_key="g", google_cx="cx")
    job = m.submit(SMS_PHISH, None, "client-demo")
    wait(m, job, done)
    clock.t += 21
    job.updated_at = job.finished_at = clock.t
    view = analysis_view(job, m).model_dump()
    assert view["status"] == "completed" and view["decision"]["label"] == "phishing_or_spam"
    assert view["advice"]["items"] and view["explanation"]["message"] == PHISH_FRIENDLY
    assert {e["kind"] for e in view["evidence"]} == {"sms_extraction", "redirect_chain", "page_text", "page_summary",
                                                     "domain_info", "screenshot", "screenshot_description",
                                                     "brand_search"}
    fed = {e["kind"] for e in view["evidence"] if e["fed_to_model"]}
    assert "page_text" not in fed and "screenshot" not in fed and "page_summary" in fed
    check_golden("completed.json", normalize(view, "an_C0mp1etedExamp1e0000A"), Analysis)
    check_golden("accepted.json", {**accepted_view(job, m).model_dump(), "analysis_id": "an_C0mp1etedExamp1e0000A",
                                   "status": "pending", "queue_position": 1}, Accepted)
    m.stop()


def test_golden_partial_no_brand_search(world, jina):
    clock = Clock()
    m = mgr(clock)                                       # no Google key -> brand search skipped
    job = m.submit(SMS_SHOP, None, "client-demo")
    wait(m, job, done)
    clock.t += 12
    job.updated_at = job.finished_at = clock.t
    view = analysis_view(job, m).model_dump()
    assert view["status"] == "partial" and view["decision"]["label"] == "legitimate"
    bs = next(e for e in view["evidence"] if e["kind"] == "brand_search")
    assert bs["status"] == "unavailable" and not bs["fed_to_model"]
    assert any("Brand search" in w for w in view["warnings"])
    check_golden("partial_no_brand_search.json", normalize(view, "an_Part1a1Examp1e000000B"), Analysis)
    m.stop()


class RateLimitError(Exception):
    """Same class name as openai.RateLimitError: what the worker sees when a free quota is used up."""


class QuotaLLM(FakeLLM):
    def create(self, messages, model, **kw):
        raise RateLimitError("429")


def test_golden_error_llm_quota(world, jina):
    world["llm"] = QuotaLLM()
    clock = Clock()
    m = mgr(clock)
    job = m.submit(SMS_SHOP, None, "client-demo")
    wait(m, job, done)
    clock.t += 3
    job.updated_at = job.finished_at = clock.t
    view = analysis_view(job, m).model_dump()
    assert view["status"] == "error" and view["error"]["code"] == "LLM_QUOTA_EXCEEDED"
    assert view["decision"] is None and view["explanation"] is None and view["advice"] is None
    check_golden("error_llm_quota.json", normalize(view, "an_Err0rQuotaExamp1e000C"), Analysis)
    m.stop()


class BlockingLLM(FakeLLM):
    def __init__(self, **kw):
        super().__init__(**kw)
        self.gate = threading.Event()

    def create(self, messages, model, **kw):
        if isinstance(messages[0]["content"], str) and messages[0]["content"].startswith("I want you to act"):
            self.gate.wait(5)
        return super().create(messages, model, **kw)


def test_golden_running(world, jina):
    setup_phish(world, jina)
    llm = BlockingLLM(extraction=PHISH_EXTRACT, detection=PHISH_DECISION, friendly=PHISH_FRIENDLY)
    world["llm"] = llm
    clock = Clock()
    m = mgr(clock, google_api_key="g", google_cx="cx")
    job = m.submit(SMS_PHISH, None, "client-demo")
    wait(m, job, lambda j: j.rec is not None and j.rec.current_step == "final_decision")
    clock.t += 15
    job.updated_at = clock.t
    view = analysis_view(job, m).model_dump()
    llm.gate.set()
    assert view["status"] == "running" and view["current_step"] == "final_decision"
    assert view["decision"] is None and view["latency_ms"] is None and view["provenance"] is None
    assert [s["name"] for s in view["execution_trace"]][-1] == "brand_search"
    check_golden("running.json", normalize(view, "an_Runn1ngExamp1e00000D"), Analysis)
    wait(m, job, done)
    m.stop()


def test_golden_pending():
    clock = Clock()
    m = JobManager(make_cfg(code_commit=COMMIT), registry(), Limits(), run_fn=run_analysis, clock=clock, env=ENV,
                   start_workers=False)
    m.submit("first synthetic message", None, "someone-else")
    job = m.submit(SMS_SHOP, None, "client-demo")
    view = analysis_view(job, m).model_dump()
    assert view["queue_position"] == 2 and view["execution_trace"] == [] and view["current_step"] is None
    check_golden("pending.json", normalize(view, "an_Pend1ngExamp1e00000E"), Analysis)


def test_golden_errors_engine_models():
    clock = Clock()
    m = JobManager(make_cfg(code_commit=COMMIT), load_registry(DEFAULT_PATH), Limits(), clock=clock,
                   env={"GEMINI_API_KEY": "x", "OPENROUTER_API_KEY": "x", "GROQ_API_KEY": "x"}, start_workers=False)
    examples = [
        JobError(401, "UNAUTHORIZED", "Missing or invalid token"),
        JobError(404, "NOT_FOUND", "Analysis not found or expired"),
        JobError(409, "MODEL_NOT_READY", "Model is not available", retry_after_s=3600,
                 reason="Daily free quota of this model is used up."),
        JobError(413, "PAYLOAD_TOO_LARGE", "Request body too large"),
        JobError(422, "INVALID_INPUT", "text must be 1..1000 characters"),
        JobError(422, "UNKNOWN_MODEL", "Unknown model"),
        JobError(429, "RATE_LIMITED", "Too many analyses from this client", retry_after_s=412),
        JobError(429, "DAILY_LIMIT_REACHED", "Daily analysis limit reached", retry_after_s=50400,
                 reason="The free daily quota of the service is used up. It resets at 00:00 UTC."),
        JobError(503, "QUEUE_FULL", "Too many analyses waiting", retry_after_s=30),
        JobError(503, "ENGINE_NOT_READY", "Engine is not ready", retry_after_s=60),
    ]
    payload = {"note": "Examples only. Every non-2xx response has this body; HTTP status in 'http'.",
               "examples": [{"http": e.status, "body": error_body(e).model_dump()} for e in examples]}
    for ex in payload["examples"]:
        ErrorBody.model_validate(ex["body"])
    check_golden("errors.json", payload, dict_model())
    check_golden("engine.json", engine_view(m).model_dump(), Engine)
    models = models_view(m).model_dump()
    assert {x["model_id"] for x in models["models"]} >= {"qwen3.5-4b", "qwen3-vl-8b", "gemma3-12b"}
    check_golden("models.json", models, Models)
    check_golden("cancel_accepted.json", CancelAccepted(analysis_id="an_Runn1ngExamp1e00000D",
                                                        status="running").model_dump(), CancelAccepted)


def dict_model():
    from pydantic import RootModel
    return RootModel[dict]


# ------------------------------------------------------------------ plain-text guard
@pytest.mark.parametrize("raw,expected", [
    ("<script>alert(1)</script>Pay now", "alert(1) Pay now"),
    ('<a href="https://x">click</a> here', "click here"),
    ("evil‮gnp.exe", "evilgnp.exe"),
    ("line1\x00\x07line2\nline3", "line1 line2 line3"),
    ("1 < 2 and 3 > 2", "1 ‹ 2 and 3 › 2"),
    ("**bold** [link](https://x)", "**bold** [link](https://x)"),     # markdown kept as plain characters
])
def test_plain(raw, expected):
    assert plain(raw) == expected


def test_plain_truncates():
    assert plain("a" * 50, 10) == "a" * 9 + "…"


def test_untrusted_page_content_is_plain_everywhere(world, jina):
    hostile = '<img src=x onerror=alert(1)>‮Evil <b>Bank</b>'
    world["llm"] = FakeLLM(summary=hostile, vision=hostile, friendly=hostile,
                           detection={"brand_impersonated": hostile, "rationales": hostile, "brief_reason": hostile,
                                      "category": True, "advice": hostile, "URL": "non"})
    world["jina"] = lambda: Resp(200, text=f"Title: {hostile}\n\nbody")
    m = mgr(Clock())
    job = m.submit(SMS_SHOP, None, "client-demo")
    wait(m, job, done)
    text = json.dumps(analysis_view(job, m).model_dump(), ensure_ascii=False)
    assert "<" not in text and ">" not in text and "‮" not in text
    assert "Evil Bank" in text
    m.stop()


def test_detail_not_in_legacy_output(world):
    res, _ = run_analysis(SMS_SHOP, make_cfg())
    assert res.detail.get("rationales") and "detail" not in res.model_dump()
