"""HTTP tests for API v1 (B5): routes, auth, common error body, headers. Fake pipeline, no network."""
import time

import pytest
from fastapi.testclient import TestClient

import worker  # noqa: F401
from worker.api_v1 import limits_from_env
from worker.jobs import JobManager, Limits
from worker.server import create_app
from worker.views import Accepted, Analysis, CancelAccepted, Engine, ErrorBody, Models

from tests.test_jobs import ENV, Pipeline, fake_result, registry
from tests.test_worker import make_cfg

TOKEN = "test-token"
AUTH = {"Authorization": f"Bearer {TOKEN}"}
C1 = {**AUTH, "X-Client-Id": "client_1"}


def app_client(pipeline=None, limits=None, start=True, **kw):
    mgr = JobManager(make_cfg(worker_token=TOKEN), registry(), limits or Limits(), run_fn=pipeline or Pipeline(),
                     env=ENV, start_workers=start)
    return TestClient(create_app(make_cfg(worker_token=TOKEN), job_manager=mgr, **kw)), mgr


def is_error(r, status, code):
    assert r.status_code == status, r.text
    body = r.json()
    ErrorBody.model_validate(body)
    assert body["error"]["code"] == code
    if status in (429, 503):
        assert body["error"]["retry_after_s"] and r.headers["Retry-After"] == str(body["error"]["retry_after_s"])
    return body


def poll(c, aid, headers=C1, timeout=5):
    end = time.time() + timeout
    while time.time() < end:
        r = c.get(f"/v1/analyses/{aid}", headers=headers)
        if r.json().get("status") in ("completed", "partial", "error"):
            return r
        time.sleep(0.02)
    raise AssertionError("not finished")


# ------------------------------------------------------------------ health / auth
def test_health_is_public_and_minimal():
    c, _ = app_client(start=False)
    r = c.get("/v1/health")
    assert r.status_code == 200 and r.json() == {"status": "ok"}


@pytest.mark.parametrize("path,method", [("/v1/engine", "get"), ("/v1/models", "get"), ("/v1/analyses", "post"),
                                         ("/v1/analyses/an_x", "get"), ("/v1/analyses/an_x", "delete")])
@pytest.mark.parametrize("auth", [None, "Bearer wrong", "Basic dGVzdA==", f"bearer{TOKEN}"])
def test_auth_required(path, method, auth):
    c, _ = app_client(start=False)
    headers = {"Authorization": auth} if auth else {}
    is_error(getattr(c, method)(path, headers=headers), 401, "UNAUTHORIZED")


def test_engine_and_models():
    c, _ = app_client(start=False)
    e = c.get("/v1/engine", headers=AUTH)
    Engine.model_validate(e.json())
    assert e.json()["ready"] is True and e.json()["default_model"] == "api-m"
    assert e.json()["limits"]["daily_jobs_limit"] == 300 and e.headers["Cache-Control"] == "no-store"
    m = c.get("/v1/models", headers=AUTH).json()
    Models.model_validate(m)
    by_id = {x["model_id"]: x for x in m["models"]}
    assert "off-m" not in by_id and by_id["nokey-m"]["status"] == "unavailable"


# ------------------------------------------------------------------ full flow
def test_create_poll_complete():
    c, _ = app_client()
    r = c.post("/v1/analyses", json={"text": "hello synthetic sms"}, headers={**C1, "X-Request-ID": "req-42"})
    assert r.status_code == 202, r.text
    Accepted.model_validate(r.json())
    aid = r.json()["analysis_id"]
    assert r.headers["Location"] == f"/v1/analyses/{aid}" and r.headers["X-Request-ID"] == "req-42"
    done = poll(c, aid).json()
    Analysis.model_validate(done)
    assert done["status"] == "completed" and done["decision"]["label"] == "legitimate"
    assert done["model"] == "api-m" and "hello synthetic sms" not in str(done)


def test_choose_model_and_error_result():
    p = Pipeline(result=fake_result(label=None, status="failed", llm_errors=["RateLimitError"]))
    c, _ = app_client(p)
    r = c.post("/v1/analyses", json={"text": "x", "model": "local-m"}, headers=C1)
    assert r.json()["model"] == "local-m"
    done = poll(c, r.json()["analysis_id"]).json()
    assert done["status"] == "error" and done["error"]["code"] == "LLM_QUOTA_EXCEEDED"
    assert p.cfgs[0].model_id == "local-m"


def test_other_client_gets_404_and_cancel():
    p = Pipeline(auto=False)
    c, _ = app_client(p)
    aid = c.post("/v1/analyses", json={"text": "x", "model": "local-m"}, headers=C1).json()["analysis_id"]
    other = {**AUTH, "X-Client-Id": "client_2"}
    is_error(c.get(f"/v1/analyses/{aid}", headers=other), 404, "NOT_FOUND")
    is_error(c.delete(f"/v1/analyses/{aid}", headers=other), 404, "NOT_FOUND")
    is_error(c.get(f"/v1/analyses/{aid}", headers=AUTH), 404, "NOT_FOUND")       # no client id at all
    assert p.started.wait(2)
    r = c.delete(f"/v1/analyses/{aid}", headers=C1)
    assert r.status_code == 202 and r.json()["status"] == "running"
    CancelAccepted.model_validate(r.json())
    p.release()
    assert poll(c, aid).json()["error"]["code"] == "CANCELLED"


def test_idempotency_header():
    c, _ = app_client(start=False)
    h = {**C1, "Idempotency-Key": "k1"}
    a = c.post("/v1/analyses", json={"text": "x"}, headers=h).json()["analysis_id"]
    assert c.post("/v1/analyses", json={"text": "x"}, headers=h).json()["analysis_id"] == a


# ------------------------------------------------------------------ input errors
@pytest.mark.parametrize("body,code", [
    ('{"text": ""}', "INVALID_INPUT"),
    ('{"text": "' + "a" * 1001 + '"}', "INVALID_INPUT"),
    ('{"text": "x", "lang": "vi"}', "INVALID_INPUT"),           # unknown field
    ('{"text": "x", "models": ["a", "b"]}', "INVALID_INPUT"),
    ('{"text": 5}', "INVALID_INPUT"),
    ('["x"]', "INVALID_INPUT"),
    ("not json", "INVALID_INPUT"),
    ('{"text": "x", "model": 3}', "INVALID_INPUT"),
    ('{"text": "x", "model": "nope"}', "UNKNOWN_MODEL"),
])
def test_bad_body(body, code):
    c, _ = app_client(start=False)
    is_error(c.post("/v1/analyses", content=body, headers={**C1, "Content-Type": "application/json"}), 422, code)


def test_model_not_ready_and_missing_client_id():
    c, _ = app_client(start=False)
    b = is_error(c.post("/v1/analyses", json={"text": "x", "model": "nokey-m"}, headers=C1), 409, "MODEL_NOT_READY")
    assert b["error"]["reason"]
    is_error(c.post("/v1/analyses", json={"text": "x"}, headers=AUTH), 422, "INVALID_INPUT")


def test_payload_too_large():
    c, _ = app_client(start=False)
    is_error(c.post("/v1/analyses", content='{"text": "' + "a" * 9000 + '"}',
                    headers={**C1, "Content-Type": "application/json"}), 413, "PAYLOAD_TOO_LARGE")


def test_rate_daily_queue_limits():
    c, _ = app_client(start=False, limits=Limits(per_client=2, global_daily=3, max_queue=100))
    for i in range(2):
        assert c.post("/v1/analyses", json={"text": f"a{i}"}, headers=C1).status_code == 202
    is_error(c.post("/v1/analyses", json={"text": "a3"}, headers=C1), 429, "RATE_LIMITED")
    c2 = {**AUTH, "X-Client-Id": "client_2"}
    assert c.post("/v1/analyses", json={"text": "b"}, headers=c2).status_code == 202
    is_error(c.post("/v1/analyses", json={"text": "b2"}, headers=c2), 429, "DAILY_LIMIT_REACHED")
    assert c.get("/v1/engine", headers=AUTH).json()["limits"]["daily_jobs_remaining"] == 0

    c, _ = app_client(start=False, limits=Limits(max_queue=1, per_client=100))
    c.post("/v1/analyses", json={"text": "a"}, headers=C1)
    is_error(c.post("/v1/analyses", json={"text": "b"}, headers=C1), 503, "QUEUE_FULL")


def test_unknown_path_and_method_use_error_body():
    c, _ = app_client(start=False)
    is_error(c.get("/v1/nope", headers=AUTH), 404, "NOT_FOUND")
    is_error(c.put("/v1/analyses/an_x", headers=AUTH), 404, "NOT_FOUND")


def test_internal_error_hides_details(monkeypatch, caplog):
    c, mgr = app_client(start=False)

    def boom(*a, **k):
        raise RuntimeError("secret sms text")
    monkeypatch.setattr(mgr, "submit", boom)
    is_error(c.post("/v1/analyses", json={"text": "secret sms text"}, headers=C1), 500, "INTERNAL")
    assert "secret sms text" not in caplog.text


# ------------------------------------------------------------------ engine not ready / legacy / env
def test_engine_not_ready_when_registry_broken(monkeypatch, tmp_path):
    bad = tmp_path / "models.yaml"
    bad.write_text("default_model: nope\nmodels: []\n")
    monkeypatch.setenv("MODELS_FILE", str(bad))
    c = TestClient(create_app(make_cfg(worker_token=TOKEN)))
    assert c.get("/v1/health").json() == {"status": "ok"}
    for r in (c.get("/v1/engine", headers=AUTH), c.post("/v1/analyses", json={"text": "x"}, headers=C1)):
        is_error(r, 503, "ENGINE_NOT_READY")


def test_engine_not_ready_when_no_model_has_a_key():
    mgr = JobManager(make_cfg(worker_token=TOKEN), registry(), Limits(), run_fn=Pipeline(), env={},
                     start_workers=False)
    from worker.registry import Registry
    mgr.registry = Registry(default_model="api-m", models={"api-m": registry().get("api-m")})
    c = TestClient(create_app(make_cfg(worker_token=TOKEN), job_manager=mgr))
    e = c.get("/v1/engine", headers=AUTH).json()
    assert e["ready"] is False and e["mode"] == "not_ready"
    is_error(c.post("/v1/analyses", json={"text": "x"}, headers=C1), 503, "ENGINE_NOT_READY")


def test_legacy_analyze_off_by_default():
    c, _ = app_client(start=False)
    assert c.post("/analyze", json={"text": "x"}, headers=AUTH).status_code in (404, 405)
    c, _ = app_client(start=False, legacy=True)
    assert c.post("/analyze", json={"text": "x"}, headers={"Authorization": "Bearer nope"}).status_code == 401


def test_limits_from_env():
    lim = limits_from_env({"GLOBAL_DAILY_JOBS": "50", "PER_CLIENT_JOBS": "3", "MAX_QUEUE": ""})
    assert (lim.global_daily, lim.per_client, lim.max_queue) == (50, 3, 20)
    for bad in ("0", "-1", "abc"):
        with pytest.raises(ValueError):
            limits_from_env({"GLOBAL_DAILY_JOBS": bad})


def test_rate_limited_model_shows_in_models_and_engine():
    from tests.test_jobs import result_with_calls
    p = Pipeline(result=result_with_calls(1, ["RateLimitError"]))
    c, mgr = app_client(p)
    aid = c.post("/v1/analyses", json={"text": "x"}, headers=C1).json()["analysis_id"]
    assert poll(c, aid).json()["error"]["code"] == "LLM_QUOTA_EXCEEDED"
    m = {x["model_id"]: x for x in c.get("/v1/models", headers=AUTH).json()["models"]}
    assert m["api-m"]["status"] == "rate_limited" and m["api-m"]["ready"] is False
    assert m["api-m"]["quota"]["resets_at"] and m["local-m"]["status"] == "available"
    assert c.get("/v1/engine", headers=AUTH).json()["ready"] is True     # local model still usable
    b = is_error(c.post("/v1/analyses", json={"text": "y"}, headers=C1), 409, "MODEL_NOT_READY")
    assert b["error"]["retry_after_s"] and b["error"]["reason"]
    assert c.post("/v1/analyses", json={"text": "y", "model": "local-m"}, headers=C1).status_code == 202


def test_engine_not_ready_when_all_models_rate_limited():
    from dataclasses import replace
    from worker.registry import Registry
    from tests.test_jobs import result_with_calls
    reg = registry()
    reg = Registry(default_model="api-m", models={"api-m": replace(reg.get("api-m"), requests_per_day=1)})
    mgr = JobManager(make_cfg(worker_token=TOKEN), reg, Limits(), run_fn=Pipeline(result=result_with_calls(2)),
                     env=ENV)
    c = TestClient(create_app(make_cfg(worker_token=TOKEN), job_manager=mgr))
    poll(c, c.post("/v1/analyses", json={"text": "x"}, headers=C1).json()["analysis_id"])
    e = c.get("/v1/engine", headers=AUTH).json()
    assert e["ready"] is False and "rate limited" in e["reason"]
    b = is_error(c.post("/v1/analyses", json={"text": "y"}, headers=C1), 503, "ENGINE_NOT_READY")
    assert b["error"]["retry_after_s"] > 60                 # until 00:00 UTC, not the generic 60 s
