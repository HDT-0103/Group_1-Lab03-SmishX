"""P7.A: web proxy for the async SmishX backend, tested only against the TEST-ONLY mock.

No external network is used: the proxy's HTTP client is wired to the mock ASGI app in memory.
"""

import hashlib
import hmac
import logging

import httpx
import pytest
from fastapi.testclient import TestClient
from mock_smishx_backend import TOKEN, create_mock_app

from app.config import Settings
from app.engines import EngineRegistry, ViGuardMLAdapter
from app.main import create_app
from app.smishx_backend import SmishXBackendEngine, clean_text, client_id_for

SALT = "test-only-salt-0123456789"
SMS = "SECRET-SMS-BODY-12345 your parcel https://dik.si/postal"
IP = "203.0.113.77"


def make(mock=None, **overrides):
    mock = mock or create_mock_app()
    settings = Settings(
        smishx_backend_url="https://mock.test",
        smishx_backend_token=TOKEN,
        smishx_client_id_salt=SALT,
        smishx_health_ttl_seconds=0.01,
        **overrides,
    )
    engine = SmishXBackendEngine(settings, transport=httpx.ASGITransport(app=mock))
    app = create_app(settings, EngineRegistry([ViGuardMLAdapter(), engine]))
    return TestClient(app, client=(IP, 5000)), mock


def post(client, scenario="completed", **extra):
    body = {"engine_id": "smishx-agent", "text": f"{SMS} [scenario:{scenario}]", **extra}
    return client.post("/api/v1/analyses", json=body)


def poll(client, analysis_id, limit=10):
    for _ in range(limit):
        body = client.get(f"/api/v1/analyses/{analysis_id}").json()
        if (
            body.get("status") in {"completed", "partial", "error"}
            or "error" in body
            and "status" not in body
        ):
            return body
    raise AssertionError("did not finish")


def test_create_poll_completed_maps_three_parts_and_evidence():
    client, _mock = make()
    created = post(client)
    assert created.status_code == 202
    body = created.json()
    assert (
        body["status"] == "pending" and body["queue_position"] == 1 and body["poll_after_ms"] == 500
    )
    first = client.get(f"/api/v1/analyses/{body['analysis_id']}").json()
    assert first["status"] == "pending" and first["prediction"] is None
    assert first["queue_position"] == 1
    running = client.get(f"/api/v1/analyses/{body['analysis_id']}").json()
    assert running["status"] == "running" and running["current_step"] == "redirect_chain"
    assert running["prediction"] is None and running["explanation"] is None
    done = poll(client, body["analysis_id"])
    assert done["status"] == "completed" and done["error"] is None
    assert (
        done["prediction"]["label"] == "phishing_or_spam" and done["prediction"]["scores"] is None
    )
    assert done["prediction"]["brand_impersonated"] == "USPS"
    assert done["prediction"]["urls"] == ["https://dik.si/postal"]
    assert done["explanation"]["summary"].startswith("This SMS message is likely a phishing")
    assert done["explanation"]["brief_reason"] and done["explanation"]["evidence_ids"] == [
        "ev_2",
        "ev_3",
    ]
    assert done["explanation"]["advice"] == ["Do not respond to this message or access the link."]
    assert done["provenance"]["comparable_to_paper"] is False and done["provenance"]["provider"]
    assert done["evidence"][1]["data"]["hops"][0] == {"host": "dik.si", "status": 301}
    assert done["evidence"][0]["fed_to_model"] is True
    assert [step["name"] for step in done["execution_trace"]][:2] == [
        "extract_urls_brands",
        "redirect_chain",
    ]


def test_partial_and_missing_explanation_message_stay_honest():
    client, _ = make()
    partial = poll(client, post(client, "partial").json()["analysis_id"])
    assert partial["status"] == "partial" and partial["prediction"]["label"] == "phishing_or_spam"
    assert partial["execution_trace"][3]["status"] == "skipped"
    assert (
        partial["evidence"][3]["status"] == "unavailable" and partial["evidence"][3]["data"] is None
    )
    assert partial["warnings"] == ["Brand search skipped: no Google key configured."]
    silent = poll(client, post(client, "no_explanation").json()["analysis_id"])
    assert silent["status"] == "partial" and silent["explanation"]["summary"] == ""
    assert silent["explanation"]["advice"]  # structured advice is still shown, nothing invented


def test_error_job_has_no_decision_but_keeps_collected_evidence():
    client, _ = make()
    body = poll(client, post(client, "error_quota").json()["analysis_id"])
    assert body["status"] == "error"
    assert body["prediction"] is None and body["explanation"] is None
    assert body["error"] == {
        "code": "LLM_QUOTA_EXCEEDED",
        "message": "The LLM provider quota was exceeded.",
    }
    assert len(body["evidence"]) == 3 and body["latency_ms"] == 4200


def test_cancel_proxies_delete_and_job_ends_cancelled():
    client, mock = make()
    job = post(client, "hold_running").json()["analysis_id"]
    assert client.get(f"/api/v1/analyses/{job}").json()["status"] == "running"
    cancelled = client.delete(f"/api/v1/analyses/{job}")
    assert cancelled.status_code == 202 and cancelled.json() == {
        "analysis_id": job,
        "status": "running",
    }
    final = client.get(f"/api/v1/analyses/{job}").json()
    assert final["status"] == "error" and final["error"]["code"] == "CANCELLED"
    assert any(call["method"] == "DELETE" for call in mock.state.calls)


@pytest.mark.parametrize(
    ("scenario", "status", "code", "retry"),
    [
        ("http_401", 502, "UPSTREAM_AUTH", None),
        ("http_409", 409, "MODEL_UNAVAILABLE", 120),
        ("http_413", 413, "REQUEST_TOO_LARGE", None),
        ("http_422", 422, "INVALID_REQUEST", None),
        ("http_422_model", 422, "UNKNOWN_MODEL", None),
        ("http_429", 429, "RATE_LIMITED", 30),
        ("http_429_daily", 429, "DAILY_LIMIT_REACHED", 3600),
        ("http_503_queue", 503, "QUEUE_FULL", 20),
        ("http_503_engine", 503, "MODEL_NOT_READY", 45),
        ("http_504", 504, "UPSTREAM_TIMEOUT", None),
        ("http_500", 502, "UPSTREAM_FAILURE", None),
        ("bad_shape", 502, "UPSTREAM_FAILURE", None),
    ],
)
def test_upstream_errors_map_to_fixed_codes_without_echo(scenario, status, code, retry):
    client, _ = make()
    response = post(client, scenario)
    assert response.status_code == status
    error = response.json()["error"]
    assert error["code"] == code and error.get("retry_after_s") == retry
    if retry is not None:
        assert response.headers["retry-after"] == str(retry)
    raw = response.text
    assert "SECRET-SMS" not in raw and TOKEN not in raw and IP not in raw


def test_model_rate_limited_is_409_with_retry():
    client, _ = make()
    response = post(client, model="groq-gpt-oss-20b")
    assert response.status_code == 409 and response.json()["error"]["retry_after_s"] == 600


def test_unknown_or_malformed_job_ids_and_expiry_are_404():
    client, _ = make()
    assert (
        client.get("/api/v1/analyses/an_doesnotexist12345").json()["error"]["code"] == "NOT_FOUND"
    )
    assert client.get("/api/v1/analyses/not-an-id").status_code == 404
    assert client.delete("/api/v1/analyses/an_doesnotexist12345").status_code == 404
    job = post(client, "get_expired").json()["analysis_id"]
    client.get(f"/api/v1/analyses/{job}")
    assert client.get(f"/api/v1/analyses/{job}").status_code == 404


def test_poll_time_failures_and_contract_violations():
    client, _ = make()
    job = post(client, "get_503").json()["analysis_id"]
    client.get(f"/api/v1/analyses/{job}")
    response = client.get(f"/api/v1/analyses/{job}")
    assert response.status_code == 503 and response.json()["error"]["retry_after_s"] == 15
    bad = post(client, "bad_job").json()["analysis_id"]
    broken = client.get(f"/api/v1/analyses/{bad}")
    assert broken.status_code == 502 and broken.json()["error"]["code"] == "UPSTREAM_FAILURE"


def test_timeout_maps_to_504_and_offline_backend_is_not_ready():
    def slow(_request):
        raise httpx.ReadTimeout("slow")

    settings = Settings(
        smishx_backend_url="https://mock.test",
        smishx_backend_token=TOKEN,
        smishx_client_id_salt=SALT,
    )
    engine = SmishXBackendEngine(settings, transport=httpx.MockTransport(slow))
    timed = TestClient(create_app(settings, EngineRegistry([ViGuardMLAdapter(), engine])))
    response = post(timed)
    assert response.status_code == 504 and response.json()["error"]["code"] == "UPSTREAM_TIMEOUT"
    # connection refused: nothing listens on this port
    settings = Settings(
        smishx_backend_url="http://127.0.0.1:9",
        smishx_backend_token=TOKEN,
        smishx_client_id_salt=SALT,
        smishx_health_ttl_seconds=0.01,
        smishx_backend_connect_timeout_seconds=0.5,
    )
    offline = TestClient(
        create_app(settings, EngineRegistry([ViGuardMLAdapter(), SmishXBackendEngine(settings)]))
    )
    info = next(
        item
        for item in offline.get("/api/v1/engines").json()["engines"]
        if item["engine_id"] == "smishx-agent"
    )
    assert (
        info["ready"] is False and info["mode"] == "not_ready" and "not reachable" in info["reason"]
    )
    down = post(offline)
    assert down.status_code == 503 and down.json()["error"]["code"] == "MODEL_NOT_READY"


def test_engines_lists_models_limits_and_async_capability():
    client, _ = make()
    engines = client.get("/api/v1/engines").json()["engines"]
    smishx = next(item for item in engines if item["engine_id"] == "smishx-agent")
    assert (
        smishx["ready"] is True
        and smishx["mode"] == "live"
        and "async_analyses" in smishx["capabilities"]
    )
    assert (
        smishx["default_model"] == "gemini-3.5-flash"
        and smishx["limits"]["daily_jobs_remaining"] == 250
    )
    models = {item["model_id"]: item for item in smishx["models"]}
    assert models["qwen3-vl-8b"]["benchmark"]["f1"] == 0.9052
    assert (
        models["groq-gpt-oss-20b"]["status"] == "rate_limited"
        and models["groq-gpt-oss-20b"]["ready"] is False
    )
    assert models["gemini-3.5-flash"]["data_notice"].startswith("Free tier")
    viguard = next(item for item in engines if item["engine_id"] == "viguard-ml")
    assert viguard["ready"] is False and viguard["models"] is None  # ViGuard unchanged
    assert TOKEN not in str(engines)


def test_backend_going_offline_flips_engine_to_not_ready():
    client, mock = make()
    assert next(
        i
        for i in client.get("/api/v1/engines").json()["engines"]
        if i["engine_id"] == "smishx-agent"
    )["ready"]
    mock.state.config["mode"] = "offline"
    import time

    time.sleep(0.05)
    info = next(
        i
        for i in client.get("/api/v1/engines").json()["engines"]
        if i["engine_id"] == "smishx-agent"
    )
    assert info["ready"] is False and info["mode"] == "not_ready"


def sid_identity(client):
    return f"sid:{client.cookies.get('sx_sid')}"


def test_headers_sent_upstream_token_idempotency_and_client_id():
    client, mock = make()
    client.get("/api/v1/engines")
    first = post(client).json()["analysis_id"]
    second = post(client).json()["analysis_id"]
    client.get(f"/api/v1/analyses/{first}")
    client.delete(f"/api/v1/analyses/{first}")
    calls = mock.state.calls
    expected = hmac.new(SALT.encode(), sid_identity(client).encode(), hashlib.sha256).hexdigest()
    assert expected == client_id_for(SALT, sid_identity(client)) and len(expected) <= 64
    assert expected != client_id_for(SALT, f"ip:{IP}")  # the IP is not the basis
    posts = [call for call in calls if call["method"] == "POST"]
    assert len(posts) == 2
    assert all(
        call["authorization"] == f"Bearer {TOKEN}" for call in calls if call["path"] != "/v1/health"
    )
    assert all(call["client_id"] == expected for call in calls if "analyses" in call["path"])
    keys = [call["idempotency_key"] for call in posts]
    assert all(keys) and keys[0] != keys[1] and all(len(key) <= 64 for key in keys)
    assert (
        posts[0]["body"]["text"].startswith("SECRET-SMS-BODY") and "model" not in posts[0]["body"]
    )
    assert {call["method"] for call in calls if call["path"].startswith("/v1/analyses/")} == {
        "GET",
        "DELETE",
    }
    assert second != first
    health = next(call for call in calls if call["path"] == "/v1/health")
    assert health["authorization"] is None  # health is called without the token


def test_session_cookie_is_random_httponly_and_reused():
    client, _ = make()
    first = post(client)
    cookie = first.headers["set-cookie"].lower()
    assert (
        "sx_sid=" in cookie
        and "httponly" in cookie
        and "samesite=strict" in cookie
        and "path=/api/v1" in cookie
    )
    assert "secure" not in cookie  # development over http; production sets Secure
    assert IP not in cookie and TOKEN not in cookie
    sid = client.cookies.get("sx_sid")
    assert sid and len(sid) >= 32
    assert "set-cookie" not in post(client).headers  # an existing session is kept
    other, mock = make()
    post(other)
    assert other.cookies.get("sx_sid") != sid  # same IP, different browser = different id
    assert post(client, "http_401").headers.get("set-cookie") is None


def test_production_cookie_is_secure(tmp_path):
    (tmp_path / "index.html").write_text("<!doctype html>")
    for folder in ("assets", "licenses"):
        (tmp_path / folder).mkdir()
    client, _ = make(production=True, frontend_dist_path=tmp_path)
    assert "secure" in post(client).headers["set-cookie"].lower()


def test_ip_change_does_not_break_polling_with_cookie():
    client, _ = make()
    job = post(client).json()["analysis_id"]
    moved = TestClient(client.app, client=("198.51.100.9", 6000))
    moved.cookies.set("sx_sid", client.cookies.get("sx_sid"), path="/api/v1")
    assert moved.get(f"/api/v1/analyses/{job}").status_code == 200


def test_cookie_less_browser_keeps_polling_via_remembered_id():
    client, _ = make()
    job = post(client, "slow").json()["analysis_id"]
    bare = TestClient(client.app, client=("198.51.100.9", 6000))  # no cookie, another IP
    assert bare.get(f"/api/v1/analyses/{job}").status_code == 200


def own_job(mock, owner_identity, job_id="an_fallbackjob0001"):
    mock.state.jobs[job_id] = {
        "id": job_id,
        "scenario": "completed",
        "model": "gemini-3.5-flash",
        "owner": client_id_for(SALT, owner_identity),
        "polls": 5,
        "cancelled": False,
    }
    return job_id


def test_ip_is_only_the_fallback_without_cookie_or_memory():
    client, mock = make()
    job = own_job(mock, f"ip:{IP}")
    assert client.get(f"/api/v1/analyses/{job}").status_code == 200
    stranger = TestClient(client.app, client=("198.51.100.9", 6000))
    assert stranger.get(f"/api/v1/analyses/{job}").status_code == 404


def test_forwarded_for_only_used_with_trusted_hops():
    client, mock = make(trusted_proxy_hops=1)
    job = own_job(mock, "ip:9.9.9.9")
    spoofed = {"X-Forwarded-For": "1.1.1.1, 9.9.9.9"}
    assert client.get(f"/api/v1/analyses/{job}", headers=spoofed).status_code == 200
    plain, mock2 = make()
    job2 = own_job(mock2, "ip:9.9.9.9")
    assert plain.get(f"/api/v1/analyses/{job2}", headers=spoofed).status_code == 404


def test_no_sms_ip_or_token_in_logs(caplog):
    caplog.set_level(logging.DEBUG)
    client, _ = make()
    job = post(client).json()["analysis_id"]
    poll(client, job)
    post(client, "http_429")
    client.delete(f"/api/v1/analyses/{job}")
    logged = caplog.text
    for secret in (
        "SECRET-SMS",
        TOKEN,
        IP,
        SALT,
        client_id_for(SALT, f"ip:{IP}"),
        client.cookies.get("sx_sid"),
    ):
        assert secret not in logged


def test_untrusted_strings_are_sanitised_but_kept_as_text():
    client, _ = make()
    body = poll(client, post(client, "xss").json()["analysis_id"])
    assert (
        "<img" in body["explanation"]["summary"]
    )  # kept as inert text; the browser renders it escaped
    assert body["prediction"]["urls"][0] == "javascript:alert(1)"
    assert clean_text("a‮b\x00c\x1b\nd", 50) == "abc\nd"
    assert len(clean_text("x" * 5000, 100)) == 100


def test_validation_and_non_async_engines():
    client, _ = make()
    assert (
        client.post(
            "/api/v1/analyses", json={"engine_id": "smishx-agent", "text": "  "}
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/api/v1/analyses", json={"engine_id": "smishx-agent", "text": "x", "extra": 1}
        ).status_code
        == 422
    )
    over = client.post("/api/v1/analyses", json={"engine_id": "smishx-agent", "text": "x" * 1001})
    assert over.status_code == 422 and over.json()["error"]["code"] == "INVALID_REQUEST"
    assert (
        client.post("/api/v1/analyses", json={"engine_id": "viguard-ml", "text": "x"}).status_code
        == 422
    )
    assert (
        client.post("/api/v1/analyses", json={"engine_id": "nope", "text": "x"}).status_code == 404
    )
    client.get("/api/v1/engines")  # discovery marks the engine ready
    legacy = client.post("/api/v1/analyze", json={"engine_id": "smishx-agent", "text": "hello"})
    assert legacy.status_code == 422  # the sync path is not offered for the async engine
    for bad in ("../x", "an_%2e%2e"):
        assert client.get(f"/api/v1/analyses/{bad}").status_code == 404


def test_settings_validation_and_env(monkeypatch):
    with pytest.raises(ValueError):
        Settings(smishx_backend_url="https://x.test")
    with pytest.raises(ValueError):
        Settings(
            smishx_backend_url="https://x.test",
            smishx_backend_token="t",
            smishx_client_id_salt="short",
        )
    with pytest.raises(ValueError):
        Settings(
            smishx_backend_url="http://x.test", smishx_backend_token="t", smishx_client_id_salt=SALT
        )
    monkeypatch.setenv("SMISHX_BACKEND_URL", "https://smishx.example/v1/")
    monkeypatch.setenv("SMISHX_BACKEND_TOKEN", "tok")
    monkeypatch.setenv("SMISHX_CLIENT_ID_SALT", SALT)
    settings = Settings.from_env()
    assert settings.smishx_backend_url == "https://smishx.example"
    assert "tok" not in repr(settings) and SALT not in repr(settings)
