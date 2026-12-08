"""SmishX worker adapter tests. The mock worker below is TEST ONLY: it is a real local HTTP
server so the production urllib transport is exercised, but it is never imported by app code."""

import copy
import json
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.engines import SmishXAgentAdapter
from app.main import create_app
from app.smishx_worker import WorkerResponse, map_worker_result

TOKEN = "unit-test-token-0123456789"
SMS = "Your parcel is on the way. Track it here: https://example.com/track"
FIXTURE = {
    "status": "ok",
    "verdict": {
        "label": "legitimate",
        "is_malicious": False,
        "confidence": None,
        "brand_impersonated": None,
        "explanation": "Reserved documentation domain.",
        "user_explanation": "This message looks safe.",
        "advice": "non",
    },
    "steps": [
        {
            "name": "extract_urls_brands",
            "source": "llm",
            "status": "ok",
            "summary": "1 URL(s), 0 brand(s) extracted",
            "latency_ms": 700,
            "evidence_ids": ["ev1"],
        },
        {
            "name": "redirect_chain",
            "source": "requests.head",
            "status": "failed",
            "summary": "timeout",
            "latency_ms": 10000,
            "evidence_ids": ["ev2"],
        },
        {
            "name": "brand_search",
            "source": "google-custom-search",
            "status": "skipped",
            "summary": "skipped (no key)",
            "latency_ms": 0,
            "evidence_ids": ["ev3"],
        },
        {
            "name": "final_decision",
            "source": "llm",
            "status": "ok",
            "summary": "model returned a decision",
            "latency_ms": 1200,
            "evidence_ids": [],
        },
    ],
    "evidence": [
        {
            "id": "ev1",
            "kind": "sms_extraction",
            "source": "llm",
            "status": "ok",
            "summary": "1 URL",
        },
        {
            "id": "ev2",
            "kind": "redirect_chain",
            "source": "requests.head",
            "status": "failed",
            "summary": "timeout",
        },
        {
            "id": "ev3",
            "kind": "brand_search",
            "source": "google-custom-search",
            "status": "skipped",
            "summary": "skipped (no key)",
        },
    ],
    "metadata": {
        "run_id": "run-test-1",
        "model": "test-model",
        "endpoint_host": "llm.test",
        "code_commit": "abc123",
        "timestamp_utc": "2026-12-07T02:58:02Z",
        "total_latency_ms": 11000,
        "params": {},
        "deviations": ["Model is not GPT-4o."],
        "comparable_to_paper": False,
    },
    "error": None,
}
FIXTURE["steps"][2]["summary"] = "skipped (no key)"


class MockWorker:
    def __init__(self):
        self.calls: list[tuple[str, str, str | None]] = []  # method, path, auth header
        self.analyze_status = 200
        self.analyze_body: object = copy.deepcopy(FIXTURE)
        self.delay = 0.0
        self.redirect = False
        outer = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def _send(self, status, body):
                raw = json.dumps(body).encode()
                self.send_response(status)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(raw)))
                self.end_headers()
                self.wfile.write(raw)

            def do_GET(self):
                outer.calls.append(("GET", self.path, self.headers.get("Authorization")))
                authed = self.headers.get("Authorization") == f"Bearer {TOKEN}"
                body = {"status": "ok", "record_mode": False}
                if authed:
                    body |= {"model": "test-model", "code_commit": "abc123"}
                self._send(200, body)

            def do_POST(self):
                length = int(self.headers.get("Content-Length") or 0)
                self.rfile.read(length)
                outer.calls.append(("POST", self.path, self.headers.get("Authorization")))
                if outer.redirect:
                    self.send_response(307)
                    self.send_header("Location", "http://127.0.0.1:9/steal")
                    self.send_header("Content-Length", "0")
                    self.end_headers()
                    return
                time.sleep(outer.delay)
                try:
                    self._send(outer.analyze_status, outer.analyze_body)
                except OSError:
                    pass

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def stop(self):
        self.server.shutdown()
        self.server.server_close()

    def count(self, method, path):
        return sum(1 for call in self.calls if call[:2] == (method, path))


@pytest.fixture
def worker():
    mock = MockWorker()
    yield mock
    mock.stop()


def make_client(url=None, recorded: Path | None = None, **kwargs):
    settings = Settings(
        smishx_worker_url=url,
        smishx_worker_token=TOKEN if url else None,
        smishx_recorded_runs_path=recorded,
        smishx_health_ttl_seconds=kwargs.pop("ttl", 60),
        **kwargs,
    )
    return TestClient(create_app(settings)), settings


def analyze(client, text=SMS, **extra):
    return client.post("/api/v1/analyze", json={"text": text, "engine_id": "smishx-agent", **extra})


def write_run(directory: Path, sms: str, name="run.json", **overrides):
    result = copy.deepcopy(FIXTURE) | overrides
    (directory / name).write_text(
        json.dumps({"sms": sms, "approved_by_user": True, "result": result}), encoding="utf-8"
    )


def free_port_url():
    import socket

    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return f"http://127.0.0.1:{sock.getsockname()[1]}"


# ---------------------------------------------------------------- defaults
def test_default_app_still_not_ready_and_unconfigured():
    client = TestClient(create_app(Settings()))
    info = client.get("/api/v1/engines").json()["engines"][1]
    assert info["ready"] is False and info["mode"] == "not_ready" and info["labels"] == []
    assert analyze(client).status_code == 503
    assert isinstance(create_app(Settings()), object)
    assert SmishXAgentAdapter().is_ready() is False


# ---------------------------------------------------------------- live mapping
def test_live_result_maps_worker_output_one_to_one(worker):
    client, _ = make_client(worker.url)
    response = analyze(client)
    assert response.status_code == 200
    body = response.json()
    assert body["engine_id"] == "smishx-agent" and body["analysis_id"] == "run-test-1"
    assert body["status"] == "completed"
    assert body["prediction"] == {
        "label": "legitimate",
        "scores": None,
        "taxonomy_version": "smishx-worker/binary-category-v1",
    }
    assert body["explanation"]["summary"] == "This message looks safe."
    assert body["explanation"]["advice"] == []  # worker advice "non" is not an advice
    assert [step["name"] for step in body["execution_trace"]] == [
        "extract_urls_brands",
        "redirect_chain",
        "brand_search",
        "final_decision",
    ]
    assert [step["status"] for step in body["execution_trace"]] == [
        "completed",
        "timeout",
        "skipped",
        "completed",
    ]
    assert [step["latency_ms"] for step in body["execution_trace"]] == [700, 10000, 0, 1200]
    assert [item["status"] for item in body["evidence"]] == ["available", "error", "unavailable"]
    assert len(body["evidence"]) == 3 and len(body["execution_trace"]) == 4  # nothing added
    assert body["latency_ms"] == 11000 and body["warnings"] == ["Model is not GPT-4o."]
    assert body["provenance"] == {
        "source": "live",
        "model": "test-model",
        "endpoint_host": "llm.test",
        "code_commit": "abc123",
        "run_at": "2026-12-07T02:58:02Z",
        "comparable_to_paper": False,
    }
    assert body["engine_version"] == "smishx-worker@abc123"
    assert worker.calls[-1][2] == f"Bearer {TOKEN}"


def test_degraded_worker_status_is_partial(worker):
    worker.analyze_body = copy.deepcopy(FIXTURE) | {"status": "degraded"}
    client, _ = make_client(worker.url)
    assert analyze(client).json()["status"] == "partial"


def test_missing_label_stays_null_not_inferred():
    data = copy.deepcopy(FIXTURE)
    data["verdict"] = {"label": None}
    result = map_worker_result(WorkerResponse.model_validate(data), "live", True)
    assert result.prediction is None and result.explanation is None and result.status == "partial"


def test_explanation_option_off(worker):
    client, _ = make_client(worker.url)
    body = analyze(client, options={"include_explanation": False}).json()
    assert body["explanation"] is None and body["prediction"] is not None


def test_engine_info_live(worker):
    client, _ = make_client(worker.url)
    info = client.get("/api/v1/engines").json()["engines"][1]
    assert info["ready"] is True and info["mode"] == "live"
    assert info["version"] == "smishx-worker@abc123"
    assert (
        info["labels"] == ["legitimate", "phishing_or_spam"] and info["max_text_codepoints"] == 1000
    )


def test_health_is_cached_for_ttl(worker):
    client, _ = make_client(worker.url, ttl=60)
    for _ in range(5):
        client.get("/api/v1/engines")
    assert worker.count("GET", "/health") == 1


# ---------------------------------------------------------------- errors
def test_offline_without_recorded_is_model_not_ready():
    client, _ = make_client(free_port_url())
    assert client.get("/api/v1/engines").json()["engines"][1]["mode"] == "not_ready"
    response = analyze(client)
    assert response.status_code == 503 and response.json()["error"]["code"] == "MODEL_NOT_READY"


def test_timeout_is_504_and_not_retried(worker):
    worker.delay = 1.5
    client, _ = make_client(worker.url, smishx_timeout_seconds=0.3)
    started = time.time()
    response = analyze(client)
    assert response.status_code == 504 and response.json()["error"]["code"] == "UPSTREAM_TIMEOUT"
    time.sleep(1.5)
    assert worker.count("POST", "/analyze") == 1 and time.time() - started < 6


@pytest.mark.parametrize(
    ("status", "body", "code", "http"),
    [
        (502, FIXTURE, "UPSTREAM_FAILURE", 502),  # worker could not reach a verdict
        (401, {"detail": "unauthorized"}, "UPSTREAM_FAILURE", 502),
        (500, {"detail": "x"}, "UPSTREAM_FAILURE", 502),
        (200, {"unexpected": True}, "UPSTREAM_FAILURE", 502),  # malformed worker response
        (429, {"detail": "busy"}, "RATE_LIMITED", 429),
        (504, {"detail": "t"}, "UPSTREAM_TIMEOUT", 504),
        (413, {"detail": "t"}, "INVALID_REQUEST", 422),
    ],
)
def test_worker_errors_map_to_contract_codes(worker, status, body, code, http):
    worker.analyze_status, worker.analyze_body = status, body
    client, _ = make_client(worker.url)
    response = analyze(client)
    assert response.status_code == http and response.json()["error"]["code"] == code
    assert "prediction" not in response.json()


def test_worker_going_down_midway_falls_back_to_recorded(worker, tmp_path):
    write_run(tmp_path, SMS)
    client, _ = make_client(worker.url, tmp_path)
    assert analyze(client).json()["provenance"]["source"] == "live"
    worker.stop()
    time.sleep(0.1)
    body = analyze(client).json()
    assert body["provenance"]["source"] == "recorded"


def test_redirect_from_worker_is_not_followed(worker):
    worker.redirect = True
    client, _ = make_client(worker.url)
    assert analyze(client).status_code == 502


def test_overlong_text_rejected_before_calling_worker(worker):
    client, _ = make_client(worker.url)
    response = analyze(client, text="x" * 1001)
    assert response.status_code == 422 and worker.count("POST", "/analyze") == 0


# ---------------------------------------------------------------- recorded replay
def test_recorded_replay_exact_match_when_offline(tmp_path):
    write_run(tmp_path, SMS)
    client, _ = make_client(free_port_url(), tmp_path)
    info = client.get("/api/v1/engines").json()["engines"][1]
    assert info["ready"] is True and info["mode"] == "recorded" and info["version"] is None
    body = analyze(client).json()
    assert body["provenance"] == {
        "source": "recorded",
        "model": "test-model",
        "endpoint_host": "llm.test",
        "code_commit": "abc123",
        "run_at": "2026-12-07T02:58:02Z",
        "comparable_to_paper": False,
    }
    assert body["warnings"][0].startswith("Replayed from a recorded run")
    assert body["prediction"]["label"] == "legitimate" and len(body["execution_trace"]) == 4


@pytest.mark.parametrize("text", [SMS + " ", SMS.upper(), "Another message entirely"])
def test_unknown_or_inexact_message_is_not_invented(tmp_path, text):
    write_run(tmp_path, SMS)
    client, _ = make_client(free_port_url(), tmp_path)
    response = analyze(client, text=text)
    body = response.json()
    assert response.status_code == 503 and body["error"]["code"] == "MODEL_NOT_READY"
    assert "no reviewed recorded run" in body["error"]["message"]
    assert "prediction" not in body


def test_live_worker_preferred_over_recorded(worker, tmp_path):
    write_run(tmp_path, SMS)
    client, _ = make_client(worker.url, tmp_path)
    assert analyze(client).json()["provenance"]["source"] == "live"


def test_recorded_loader_skips_invalid_unapproved_and_failed_files(tmp_path):
    (tmp_path / "bad.json").write_text("{not json", encoding="utf-8")
    (tmp_path / "unapproved.json").write_text(
        json.dumps({"sms": SMS, "approved_by_user": False, "result": FIXTURE}), encoding="utf-8"
    )
    (tmp_path / "wrongshape.json").write_text(
        json.dumps({"sms": SMS, "approved_by_user": True, "result": {"status": "ok"}}),
        encoding="utf-8",
    )
    write_run(tmp_path, SMS, name="failed.json", status="failed")
    (tmp_path / "notes.txt").write_text("x", encoding="utf-8")
    client, _ = make_client(free_port_url(), tmp_path)
    assert client.get("/api/v1/engines").json()["engines"][1]["mode"] == "not_ready"
    assert analyze(client).status_code == 503


def test_recorded_picks_up_new_files(tmp_path, ttl=0.05):
    client, _ = make_client(free_port_url(), tmp_path, ttl=0.05)
    assert analyze(client).status_code == 503
    write_run(tmp_path, SMS)
    time.sleep(0.1)
    assert analyze(client).status_code == 200


def test_missing_recorded_directory_is_not_ready(tmp_path):
    client, _ = make_client(free_port_url(), tmp_path / "nope")
    assert client.get("/api/v1/engines").json()["engines"][1]["mode"] == "not_ready"


def test_committed_recorded_runs_are_valid_and_cover_demo_samples():
    root = Path(__file__).resolve().parents[1] / "recorded_runs" / "smishx"
    client, _ = make_client(free_port_url(), root)
    assert client.get("/api/v1/engines").json()["engines"][1]["mode"] == "recorded"
    docs = [
        json.loads(path.read_text(encoding="utf-8"))
        for path in root.glob("*.json")
        if path.name != "manifest.json"
    ]
    assert len(docs) >= 10
    for doc in docs:  # every committed run replays through the real engine
        body = analyze(client, text=doc["sms"]).json()
        assert body["provenance"]["source"] == "recorded"
        assert body["provenance"]["comparable_to_paper"] is False
        assert body["prediction"]["label"] == doc["result"]["verdict"]["label"]  # unchanged output
    assert any(  # at least one recorded run keeps a failed tool step, as it really happened
        step["status"] == "failed" for doc in docs for step in doc["result"]["steps"]
    )


def test_manifest_matches_runs_and_demo_file_is_generated():
    import importlib.util

    root = Path(__file__).resolve().parents[1] / "recorded_runs" / "smishx"
    manifest = json.loads((root / "manifest.json").read_text(encoding="utf-8"))
    files = {path.name for path in root.glob("*.json")} - {"manifest.json"}
    assert {case["run_file"] for case in manifest["cases"]} == files  # no orphan, no missing run
    assert len({case["id"] for case in manifest["cases"]}) == len(manifest["cases"])
    for case in manifest["cases"]:
        assert case["expected_label"] in {"legitimate", "phishing_or_spam"}
        assert json.loads((root / case["run_file"]).read_text(encoding="utf-8"))["approved_by_user"]
    for case in manifest["cases"]:  # the model named per case is the one that produced the run
        run = json.loads((root / case["run_file"]).read_text(encoding="utf-8"))
        assert case["model"] == run["result"]["metadata"]["model"]
    by_id = {case["id"]: case for case in manifest["cases"]}
    for case_id in ("f-delivery-legit", "i-bank-phish-brand", "j-parcel-phish"):
        assert by_id[case_id]["model"] == "gemini-3.5-flash"  # flash-lite extracted no URL
    f_run = json.loads((root / by_id["f-delivery-legit"]["run_file"]).read_text(encoding="utf-8"))
    # f is a genuine model miss kept as recorded (team expects legitimate)
    assert by_id["f-delivery-legit"]["expected_label"] != f_run["result"]["verdict"]["label"]
    path = Path(__file__).resolve().parents[1] / "scripts" / "export_smishx_demos.py"
    spec = importlib.util.spec_from_file_location("export_smishx_demos", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    current = module.TARGET.read_text(encoding="utf-8").replace("\r\n", "\n")
    assert current == module.render(), "run backend/scripts/export_smishx_demos.py"


def test_manifest_is_not_mistaken_for_a_run(tmp_path):
    (tmp_path / "manifest.json").write_text('{"cases": []}', encoding="utf-8")
    client, _ = make_client(free_port_url(), tmp_path)
    assert client.get("/api/v1/engines").json()["engines"][1]["mode"] == "not_ready"


# ---------------------------------------------------------------- secrets and config
def test_token_never_leaks(worker, tmp_path):
    write_run(tmp_path, SMS)
    client, settings = make_client(worker.url, tmp_path)
    surfaces = [
        repr(settings),
        str(settings),
        client.get("/api/v1/engines").text,
        analyze(client).text,
        analyze(client, text="x" * 1001).text,
        client.post("/api/v1/compare", json={"text": SMS}).text,
    ]
    worker.analyze_status = 500
    surfaces.append(analyze(client).text)
    assert all(TOKEN not in surface for surface in surfaces)


def test_sms_not_logged(worker, caplog):
    caplog.set_level("DEBUG")
    client, _ = make_client(worker.url)
    secret = "SECRET-SMS-CONTENT https://example.com/x"
    worker.analyze_status = 500
    analyze(client, text=secret)
    assert "SECRET-SMS-CONTENT" not in caplog.text


@pytest.mark.parametrize(
    "kwargs",
    [
        {"smishx_worker_url": "ftp://x"},
        {
            "smishx_worker_url": "http://worker.example.com",
            "smishx_worker_token": "t",
        },  # plain http off-host
        {"smishx_worker_url": "https://user:pw@worker.example.com", "smishx_worker_token": "t"},
        {"smishx_worker_url": "https://worker.example.com"},  # token required
        {"smishx_worker_url": "https://worker.example.com?x=1", "smishx_worker_token": "t"},
    ],
)
def test_settings_reject_unsafe_worker_config(kwargs):
    with pytest.raises(ValueError):
        Settings(**kwargs)


def test_settings_accept_https_and_loopback_http():
    Settings(smishx_worker_url="https://worker.example.com", smishx_worker_token="t")
    Settings(smishx_worker_url="http://127.0.0.1:8099", smishx_worker_token="t")


def test_from_env(monkeypatch, tmp_path):
    monkeypatch.setenv("SMISHX_WORKER_URL", "https://worker.example.com/")
    monkeypatch.setenv("SMISHX_WORKER_TOKEN", "t")
    monkeypatch.setenv("SMISHX_RECORDED_RUNS_PATH", str(tmp_path))
    settings = Settings.from_env()
    assert settings.smishx_worker_url == "https://worker.example.com"
    assert settings.smishx_recorded_runs_path == tmp_path


def test_compare_keeps_engines_independent(worker):
    client, _ = make_client(worker.url)
    body = client.post("/api/v1/compare", json={"text": SMS}).json()
    assert body["status"] == "partial"
    smishx = next(item for item in body["engines"] if item["engine_id"] == "smishx-agent")
    assert smishx["status"] == "completed"
    assert next(i for i in body["engines"] if i["engine_id"] == "viguard-ml")["status"] == "error"
