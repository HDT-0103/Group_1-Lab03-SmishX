"""Offline tests for the async job manager (B3). Fake pipeline; no network, no keys."""
import threading
import time
from datetime import datetime, timezone

import pytest

import worker  # noqa: F401
from worker.jobs import JobError, JobManager, Limits, classify_failure
from worker.recorder import Recorder
from worker.registry import ModelSpec, Registry
from worker.runner import run_analysis
from worker.schema import AnalysisResult, ExecutionStep, RunMetadata, Verdict

from tests.test_worker import SMS_OK, FakeLLM, make_cfg, world  # noqa: F401

ENV = {"API_KEY": "k"}


def registry():
    api = ModelSpec(id="api-m", display_name="API", provider="groq", kind="api",
                    base_url="https://api.test/v1", model="m", api_key_env="API_KEY", deadline_s=30)
    local = ModelSpec(id="local-m", display_name="Local", provider="ollama", kind="local",
                      base_url="http://ollama:11434/v1", model="q:4b", deadline_s=60)
    nokey = ModelSpec(id="nokey-m", display_name="NoKey", provider="x", kind="api",
                      base_url="https://x.test/v1", model="x", api_key_env="MISSING_KEY")
    off = ModelSpec(id="off-m", display_name="Off", provider="x", kind="api",
                    base_url="https://x.test/v1", model="x", api_key_env="API_KEY", enabled=False)
    return Registry(default_model="api-m", models={m.id: m for m in (api, local, nokey, off)})


def fake_result(label="legitimate", status="ok", llm_errors=(), steps=(), error=None):
    v = Verdict(label=label, is_malicious=(label == "phishing_or_spam") if label else None)
    meta = RunMetadata(run_id="r", model="m", endpoint_host="h", code_commit="c", timestamp_utc="t",
                       total_latency_ms=1, params={}, deviations=[], llm_errors=list(llm_errors))
    return AnalysisResult(status=status, verdict=v, steps=list(steps), evidence=[], metadata=meta, error=error)


class Pipeline:
    """Fake run_fn. Each call blocks until release() (or returns at once when auto=True)."""
    def __init__(self, auto=True, result=None):
        self.auto, self.result = auto, result or fake_result()
        self.calls, self.texts, self.cfgs = 0, [], []
        self.started = threading.Event()
        self.gate = threading.Event()

    def __call__(self, text, cfg, rec=None):
        self.calls += 1
        self.texts.append(text)
        self.cfgs.append(cfg)
        self.started.set()
        if not self.auto:
            self.gate.wait(5)
            if rec is not None:
                try:
                    rec.check_deadline()          # emulate the next step boundary
                except Exception:
                    return fake_result(label=None, status="failed"), {}
        res = self.result() if callable(self.result) else self.result
        return res, {"screenshot_0.png": b"png"}

    def release(self):
        self.gate.set()


class Clock:
    def __init__(self, t=datetime(2026, 12, 9, 10, 0, tzinfo=timezone.utc).timestamp()):
        self.t = t

    def __call__(self):
        return self.t


def manager(pipeline=None, limits=None, clock=None, start=True):
    return JobManager(make_cfg(), registry(), limits or Limits(), run_fn=pipeline or Pipeline(),
                      clock=clock or time.time, env=ENV, start_workers=start)


def wait_done(m, job, client="c1", timeout=5):
    end = time.time() + timeout
    while time.time() < end:
        if m.get(job.id, client).status in ("completed", "partial", "error"):
            return m.get(job.id, client)
        time.sleep(0.01)
    raise AssertionError("job did not finish")


# ---------------------------------------------------------------- basics
def test_submit_and_complete():
    p = Pipeline()
    m = manager(p)
    job = m.submit("  hello " + SMS_OK + "  ", None, "c1")
    assert job.id.startswith("an_") and len(job.id) == 25
    done = wait_done(m, job)
    assert done.status == "completed" and done.model_id == "api-m" and done.result.verdict.label == "legitimate"
    assert p.texts == [("hello " + SMS_OK)]            # trimmed text reached the pipeline
    assert p.cfgs[0].llm_api_key == "k" and p.cfgs[0].model_id == "api-m"
    assert done.text is None                            # SMS not kept on the job
    m.stop()


def test_ids_are_random_128_bit():
    m = manager(start=False, limits=Limits(per_client=1000, max_queue=1000))
    ids = {m.submit(f"sms {i}", None, "c1").id for i in range(200)}
    assert len(ids) == 200 and all(len(i) == 25 for i in ids)


@pytest.mark.parametrize("res,status,code", [
    (fake_result(status="ok"), "completed", None),
    (fake_result(status="degraded"), "partial", None),
    (fake_result(label=None, status="failed", llm_errors=["RateLimitError"]), "error", "LLM_QUOTA_EXCEEDED"),
    (fake_result(label=None, status="failed", llm_errors=["APIConnectionError"]), "error", "LLM_PROVIDER_ERROR"),
    (fake_result(label=None, status="failed", error="model returned no valid decision"), "error", "LLM_INVALID_OUTPUT"),
    (fake_result(label=None, status="failed", error="pipeline aborted: KeyError"), "error", "INTERNAL"),
])
def test_status_and_error_codes(res, status, code):
    m = manager(Pipeline(result=res))
    done = wait_done(m, m.submit("x", None, "c1"))
    assert (done.status, done.error_code) == (status, code)
    m.stop()


def test_deadline_classified():
    step = ExecutionStep(name="final_decision", source="llm", status="skipped",
                         summary="analysis deadline exceeded", latency_ms=0)
    assert classify_failure(fake_result(label=None, status="failed", steps=[step])) == "DEADLINE_EXCEEDED"


def test_pipeline_crash_is_internal_and_not_logged(caplog):
    def boom(text, cfg, rec=None):
        raise RuntimeError("secret " + text)
    m = manager(boom)
    done = wait_done(m, m.submit("my private sms", None, "c1"))
    assert (done.status, done.error_code) == ("error", "INTERNAL")
    assert "my private sms" not in caplog.text and "secret" not in caplog.text
    m.stop()


# ---------------------------------------------------------------- client binding
def test_other_client_gets_404():
    m = manager(start=False)
    job = m.submit("x", None, "client-a")
    for client in ("client-b", "", "client-a "):
        with pytest.raises(JobError) as e:
            m.get(job.id, client)
        assert (e.value.status, e.value.code) == (404, "NOT_FOUND")
        with pytest.raises(JobError):
            m.cancel(job.id, client)
    assert m.get(job.id, "client-a") is job
    with pytest.raises(JobError, match="NOT_FOUND"):
        m.get("an_doesnotexist", "client-a")


@pytest.mark.parametrize("client", [None, "", "x" * 65, "has space", "ümlaut"])
def test_invalid_client_id(client):
    with pytest.raises(JobError) as e:
        manager(start=False).submit("x", None, client)
    assert (e.value.status, e.value.code) == (422, "INVALID_INPUT")


# ---------------------------------------------------------------- input / model checks
@pytest.mark.parametrize("text", ["", "   ", "a" * 1001, None])
def test_invalid_text(text):
    with pytest.raises(JobError) as e:
        manager(start=False).submit(text, None, "c1")
    assert e.value.code == "INVALID_INPUT"


def test_text_limit_counts_code_points():
    m = manager(start=False)
    m.submit("😀" * 1000, None, "c1")                  # 1000 code points (4000 bytes) is allowed


@pytest.mark.parametrize("model,status,code", [("nope", 422, "UNKNOWN_MODEL"), ("off-m", 422, "UNKNOWN_MODEL"),
                                               ("nokey-m", 409, "MODEL_NOT_READY")])
def test_model_checks(model, status, code):
    with pytest.raises(JobError) as e:
        manager(start=False).submit("x", model, "c1")
    assert (e.value.status, e.value.code) == (status, code)
    if code == "MODEL_NOT_READY":
        assert e.value.reason == "not configured: missing API key"


# ---------------------------------------------------------------- limits
def test_per_client_rate_limit():
    clock = Clock()
    m = manager(start=False, clock=clock)
    for i in range(5):
        m.submit(f"sms {i}", None, "c1")
    with pytest.raises(JobError) as e:
        m.submit("sms 5", None, "c1")
    assert (e.value.status, e.value.code) == (429, "RATE_LIMITED") and 0 < e.value.retry_after_s <= 601
    m.submit("other client", None, "c2")              # other clients unaffected
    clock.t += 601
    m.submit("sms 6", None, "c1")


def test_global_daily_limit_and_reset():
    clock = Clock()
    m = manager(start=False, clock=clock, limits=Limits(global_daily=3, per_client=100, max_queue=100))
    for i in range(3):
        m.submit(f"sms {i}", None, f"c{i}")
    assert m.daily_remaining()[0] == 0
    with pytest.raises(JobError) as e:
        m.submit("one more", None, "c9")
    assert (e.value.status, e.value.code) == (429, "DAILY_LIMIT_REACHED")
    assert e.value.retry_after_s == 14 * 3600           # 10:00 UTC -> midnight
    assert "00:00 UTC" in e.value.reason
    clock.t += 14 * 3600                                # next UTC day
    m.submit("new day", None, "c9")
    assert m.daily_remaining()[0] == 2


def test_queue_full():
    m = manager(start=False, limits=Limits(max_queue=2, per_client=100))
    m.submit("a", None, "c1")
    m.submit("b", None, "c1")
    with pytest.raises(JobError) as e:
        m.submit("c", None, "c1")
    assert (e.value.status, e.value.code) == (503, "QUEUE_FULL") and e.value.retry_after_s


# ---------------------------------------------------------------- lanes, positions, cancel
def test_local_lane_runs_one_at_a_time_and_positions():
    p = Pipeline(auto=False)
    m = manager(p)
    first = m.submit("first", "local-m", "c1")
    assert p.started.wait(2)
    second = m.submit("second", "local-m", "c1")
    third = m.submit("third", "local-m", "c1")
    time.sleep(0.1)
    assert m.get(first.id, "c1").status == "running"
    assert (m.queue_position(second), m.queue_position(third)) == (1, 2)
    assert second.text == "second"                    # still queued: text held until a worker takes it
    assert p.calls == 1
    p.release()
    for j in (first, second, third):
        assert wait_done(m, j).status == "completed"
    assert p.calls == 3 and m.queue_position(first) is None
    m.stop()


def test_api_lane_not_blocked_by_local_lane():
    p = Pipeline(auto=False)
    m = manager(p)
    m.submit("local job", "local-m", "c1")
    assert p.started.wait(2)
    api_job = m.submit("api job", "api-m", "c1")
    end = time.time() + 2
    while p.calls < 2 and time.time() < end:
        time.sleep(0.01)
    assert p.calls == 2 and m.get(api_job.id, "c1").status == "running"
    p.release()
    m.stop()


def test_cancel_pending():
    p = Pipeline(auto=False)
    m = manager(p)
    m.submit("blocker", "local-m", "c1")
    assert p.started.wait(2)
    queued = m.submit("queued", "local-m", "c1")
    assert m.cancel(queued.id, "c1") == "pending"
    assert (queued.status, queued.error_code, queued.text) == ("error", "CANCELLED", None)
    p.release()
    time.sleep(0.2)
    assert p.texts == ["blocker"]                     # cancelled job never ran
    m.stop()


def test_cancel_running():
    p = Pipeline(auto=False)
    m = manager(p)
    job = m.submit("running", "local-m", "c1")
    assert p.started.wait(2)
    assert m.cancel(job.id, "c1") == "running"
    p.release()
    done = wait_done(m, job)
    assert (done.status, done.error_code) == ("error", "CANCELLED")
    assert m.cancel(job.id, "c1") == "error"          # cancelling a finished job changes nothing
    m.stop()


def test_recorder_cancel_stops_real_pipeline(world):
    ev = threading.Event()
    ev.set()
    res, _ = run_analysis(SMS_OK, make_cfg(), rec=Recorder(30, cancel_event=ev))
    assert res.verdict.label is None                  # never a guessed label
    assert all(s.status == "skipped" and "cancelled" in s.summary for s in res.steps)
    assert world["llm"].calls == []


def test_current_step_visible_while_running(world):
    seen = []
    rec = Recorder(30)
    inner = world["llm"].create

    def spy(messages, model, **kw):
        seen.append(rec.current_step)
        return inner(messages, model, **kw)
    world["llm"].create = spy
    run_analysis(SMS_OK, make_cfg(), rec=rec)
    assert "extract_urls_brands" in seen and "final_decision" in seen
    assert rec.current_step is None


# ---------------------------------------------------------------- idempotency, cache, TTL
def test_idempotency_key():
    m = manager(start=False)
    a = m.submit("x", None, "c1", idempotency_key="k-1")
    assert m.submit("x", None, "c1", idempotency_key="k-1") is a
    b = m.submit("x", None, "c2", idempotency_key="k-1")   # same key, other client: new job
    assert b is not a
    with pytest.raises(JobError, match="INVALID_INPUT"):
        m.submit("x", None, "c1", idempotency_key="bad key with spaces")


def test_cache_hit_is_instant_and_not_counted_daily():
    p = Pipeline()
    m = manager(p, limits=Limits(global_daily=1, per_client=100))
    first = wait_done(m, m.submit("same sms", None, "c1"))
    again = m.submit("same sms", None, "c2")          # daily limit is 1 and already used
    assert again.from_cache and again.status == "completed" and p.calls == 1
    assert again.result is not first.result and again.result.metadata.params["cached"] is True
    other_model = None
    with pytest.raises(JobError, match="DAILY_LIMIT_REACHED"):
        other_model = m.submit("same sms", "local-m", "c1")   # cache is per model
    assert other_model is None
    m.stop()


def test_failed_runs_are_not_cached():
    p = Pipeline(result=fake_result(label=None, status="failed", llm_errors=["APIConnectionError"]))
    m = manager(p, limits=Limits(per_client=100))
    wait_done(m, m.submit("sms", None, "c1"))
    wait_done(m, m.submit("sms", None, "c1"))
    assert p.calls == 2
    m.stop()


def test_results_expire_after_ttl():
    clock = Clock()
    p = Pipeline()
    m = JobManager(make_cfg(), registry(), Limits(ttl_s=3600), run_fn=p, clock=clock, env=ENV)
    job = m.submit("x", None, "c1")
    wait_done(m, job)
    assert m.expires_at(job) == job.finished_at + 3600
    clock.t += 3599
    m.get(job.id, "c1")
    clock.t += 2
    with pytest.raises(JobError, match="NOT_FOUND"):
        m.get(job.id, "c1")
    m.stop()


def test_screenshots_are_not_kept_on_jobs():
    m = manager(Pipeline())
    done = wait_done(m, m.submit("x", None, "c1"))
    assert not any(isinstance(v, (bytes, bytearray)) for v in vars(done).values())
    m.stop()


def test_job_repr_has_no_sms():
    m = manager(start=False)
    job = m.submit("very private text", None, "c1")
    assert "very private text" not in repr(job)


# ---------------------------------------------------------------- B6: per-model quota and provider 429
def quota_registry(rpd=None):
    from dataclasses import replace
    r = registry()
    r.models["api-m"] = replace(r.models["api-m"], requests_per_day=rpd)
    return r


def result_with_calls(n, llm_errors=()):
    res = fake_result(label=None if llm_errors else "legitimate", status="failed" if llm_errors else "ok",
                      llm_errors=llm_errors)
    res.metadata.llm_calls = n
    return res


def qmanager(p, clock, rpd=None, **lim):
    return JobManager(make_cfg(), quota_registry(rpd), Limits(per_client=100, **lim), run_fn=p, clock=clock, env=ENV)


def test_provider_429_pauses_model_with_backoff():
    clock = Clock()
    p = Pipeline(result=result_with_calls(1, ["RateLimitError"]))
    m = qmanager(p, clock, model_cooldown_s=60, model_cooldown_max_s=100)
    spec = m.registry.get("api-m")
    assert wait_done(m, m.submit("a", None, "c1")).error_code == "LLM_QUOTA_EXCEEDED"
    st = m.model_state(spec)
    assert (st.status, st.retry_after_s, st.ready) == ("rate_limited", 60, False)
    with pytest.raises(JobError) as e:
        m.submit("b", None, "c1")
    assert (e.value.status, e.value.code, e.value.retry_after_s) == (409, "MODEL_NOT_READY", 60)
    assert "rate limiting" in e.value.reason
    m.submit("local still works", "local-m", "c1")      # other models unaffected
    clock.t += 61
    wait_done(m, m.submit("c", None, "c1"))             # second 429 -> pause doubles, capped at 100
    assert m.model_state(spec).retry_after_s == 100
    clock.t += 101
    p.result = result_with_calls(5)
    wait_done(m, m.submit("d", None, "c1"))             # success resets the backoff
    p.result = result_with_calls(1, ["RateLimitError"])
    wait_done(m, m.submit("e", None, "c1"))
    assert m.model_state(spec).retry_after_s == 60
    m.stop()


def test_quota_error_without_label_also_pauses():
    clock = Clock()
    p = Pipeline(result=result_with_calls(3, ["RateLimitError"]))
    p.result.verdict.label = "legitimate"                # 429 on a late step, decision still made
    p.result.status = "degraded"
    m = qmanager(p, clock)
    assert wait_done(m, m.submit("a", None, "c1")).status == "partial"
    assert m.model_state(m.registry.get("api-m")).status == "rate_limited"
    m.stop()


def test_requests_per_day_estimate_and_reset():
    clock = Clock()
    p = Pipeline(result=result_with_calls(4))
    m = qmanager(p, clock, rpd=10)
    spec = m.registry.get("api-m")
    st = m.model_state(spec)
    assert (st.requests_per_day, st.remaining_today_estimate) == (10, 10)
    wait_done(m, m.submit("a", None, "c1"))
    wait_done(m, m.submit("b", None, "c1"))
    assert m.model_state(spec).remaining_today_estimate == 2
    wait_done(m, m.submit("c", None, "c1"))             # goes over: 12 of 10 (estimate)
    st = m.model_state(spec)
    assert (st.status, st.remaining_today_estimate, st.retry_after_s) == ("rate_limited", 0, 14 * 3600)
    with pytest.raises(JobError) as e:
        m.submit("d", None, "c1")
    assert e.value.code == "MODEL_NOT_READY" and "00:00 UTC" in e.value.reason
    clock.t += 14 * 3600                                # next UTC day
    assert m.model_state(spec).remaining_today_estimate == 10
    m.submit("e", None, "c1")
    m.stop()


def test_cache_hits_and_local_models_use_no_quota():
    clock = Clock()
    p = Pipeline(result=result_with_calls(4))
    m = qmanager(p, clock, rpd=10)
    wait_done(m, m.submit("same", None, "c1"))
    m.submit("same", None, "c1")                         # cache hit
    assert m.model_state(m.registry.get("api-m")).remaining_today_estimate == 6
    wait_done(m, m.submit("x", "local-m", "c1"))
    st = m.model_state(m.registry.get("local-m"))
    assert (st.status, st.requests_per_day) == ("available", None)
    m.stop()


def test_queued_job_fails_fast_when_model_paused():
    clock = Clock()
    p = Pipeline(auto=False, result=result_with_calls(1, ["RateLimitError"]))
    m = JobManager(make_cfg(), quota_registry(), Limits(per_client=100, api_workers=1), run_fn=p, clock=clock,
                   env=ENV)
    first = m.submit("a", None, "c1")
    assert p.started.wait(2)
    queued = m.submit("b", None, "c1")
    p.release()
    assert wait_done(m, queued).error_code == "LLM_QUOTA_EXCEEDED"
    assert p.calls == 1 and wait_done(m, first).error_code == "LLM_QUOTA_EXCEEDED"
    m.stop()


# ---------------------------------------------------------------- local model server checks
def local_mgr(probe, env=None, start=False):
    return JobManager(make_cfg(), registry(), Limits(per_client=100), run_fn=Pipeline(),
                      env={**ENV, **(env or {})}, start_workers=start, local_probe=probe)


def test_local_model_unavailable_when_ollama_down():
    m = local_mgr(lambda url: None)
    st = m.model_state(m.registry.get("local-m"))
    assert (st.status, st.reason) == ("unavailable", "The local model server (Ollama) is not reachable yet.")
    with pytest.raises(JobError) as e:
        m.submit("x", "local-m", "c1")
    assert (e.value.status, e.value.code) == (409, "MODEL_NOT_READY")
    m.submit("x", "api-m", "c1")                        # API models do not depend on Ollama


@pytest.mark.parametrize("served,ok", [({"q:4b"}, True), ({"q:latest"}, False), ({"q:4b-instruct"}, False), ({"other:1b"}, False),
                                       (set(), False)])
def test_local_model_must_be_downloaded(served, ok):
    m = local_mgr(lambda url: served)
    st = m.model_state(m.registry.get("local-m"))
    assert st.ready is ok
    if not ok:
        assert "not downloaded" in st.reason


def test_probe_is_cached():
    calls = []

    def probe(url):
        calls.append(url)
        return {"q:4b"}
    m = local_mgr(probe)
    for _ in range(5):
        m.model_state(m.registry.get("local-m"))
    m.submit("x", "local-m", "c1")
    assert calls == ["http://ollama:11434/v1"]


@pytest.mark.parametrize("hosted,ready", [(None, True), ("none", False), ("local-m", True), ("other", False),
                                          ("other, local-m", True)])
def test_local_models_hosted(hosted, ready):
    env = {} if hosted is None else {"LOCAL_MODELS_HOSTED": hosted}
    m = local_mgr(lambda url: {"q:4b"}, env)
    st = m.model_state(m.registry.get("local-m"))
    assert st.ready is ready
    if not ready:
        assert "Not hosted on this server" in st.reason


def test_probe_ollama_real_http():
    import http.server
    import json as _json
    import socketserver

    class H(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            body = _json.dumps({"object": "list", "data": [{"id": "qwen3.5:4b"}]}).encode()
            self.send_response(200 if self.path == "/v1/models" else 404)
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *a):
            pass
    from tests.conftest import REAL_PROBE_OLLAMA as probe
    srv = socketserver.TCPServer(("127.0.0.1", 0), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        port = srv.server_address[1]
        assert probe(f"http://127.0.0.1:{port}/v1") == {"qwen3.5:4b"}
        assert probe(f"http://127.0.0.1:{port}/nope") is None          # 404 -> not reachable
    finally:
        srv.shutdown()
        srv.server_close()
    assert probe("http://127.0.0.1:1/v1") is None                       # nothing listening
