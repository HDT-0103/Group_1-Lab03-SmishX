import asyncio
import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.analysis import AnalysisService
from app.config import Settings
from app.contracts import (
    AnalysisResult,
    EngineInfo,
    ErrorCode,
    MessageRequest,
    Prediction,
)
from app.engines import EngineRegistry, SmishXAgentAdapter, ViGuardMLAdapter
from app.errors import ServiceError
from app.main import create_app


@pytest.fixture
def client():
    with TestClient(create_app(Settings())) as instance:
        yield instance


def test_health_is_independent_of_models(client):
    response = client.get("/api/v1/health")
    assert response.json() == {"status": "ok", "api_version": "v1"}
    assert response.headers["cache-control"] == "no-store"


def test_discovery_honest_taxonomies_and_versions(client):
    engines = client.get("/api/v1/engines").json()["engines"]
    assert [engine["engine_id"] for engine in engines] == ["viguard-ml", "smishx-agent"]
    assert all(not engine["ready"] and engine["version"] is None for engine in engines)
    assert engines[0]["labels"] == ["Safe", "Advertisement", "Scam"]
    assert engines[1]["labels"] == []


@pytest.mark.parametrize("engine_id", ["viguard-ml", "smishx-agent"])
def test_real_adapters_return_not_ready(client, engine_id):
    response = client.post(
        "/api/v1/analyze", json={"text": "Tin nhắn hư cấu", "engine_id": engine_id}
    )
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "MODEL_NOT_READY"
    assert response.json()["engine_id"] == engine_id
    assert "prediction" not in response.json()


def test_compare_both_unavailable_preserves_both_errors(client):
    response = client.post("/api/v1/compare", json={"text": "Tin nhắn hư cấu"})
    assert response.status_code == 503
    body = response.json()
    assert body["status"] == "error"
    assert len(body["engines"]) == 2
    assert all(item["error"]["code"] == "MODEL_NOT_READY" for item in body["engines"])


@pytest.mark.parametrize(
    "payload",
    [
        {},
        {"text": ""},
        {"text": " \t\n\u00a0"},
        {"text": 123},
        {"text": "x", "options": {"include_explanation": "true"}},
        {"text": "x", "options": {"extra": True}},
        {"text": "x", "extra": True},
        {"text": "😀" * 5001},
        {"text": "\ud800"},
    ],
)
def test_validation_sanitized_and_strict(client, payload):
    response = client.post(
        "/api/v1/compare",
        content=json.dumps(payload),
        headers={"Content-Type": "application/json"},
    )
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "INVALID_REQUEST"
    assert "input" not in response.text and "detail" not in response.text


def test_malformed_json_does_not_echo_input(client):
    response = client.post(
        "/api/v1/analyze",
        content='{"secret_sms":"private-otp-123",',
        headers={"Content-Type": "application/json"},
    )
    assert response.status_code == 422
    assert "private-otp" not in response.text


def test_unknown_engine_and_route(client):
    response = client.post("/api/v1/analyze", json={"engine_id": "unknown", "text": "fiction"})
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "ENGINE_NOT_FOUND"
    assert client.get("/api/v1/missing").json()["error"]["code"] == "NOT_FOUND"


def test_body_size_limit_including_chunked(client):
    body = b'{"text":"' + b"x" * 70000 + b'"}'
    for content in (body, iter([body[:30000], body[30000:]])):
        response = client.post("/api/v1/compare", content=content)
        assert response.status_code == 413
        assert response.json()["error"]["code"] == "REQUEST_TOO_LARGE"


def test_cors_is_allowlisted():
    with TestClient(create_app(Settings(allowed_origins=("http://127.0.0.1:5173",)))) as client:
        for origin, allowed in [
            ("http://127.0.0.1:5173", True),
            ("https://untrusted.invalid", False),
        ]:
            response = client.options(
                "/api/v1/analyze",
                headers={
                    "Origin": origin,
                    "Access-Control-Request-Method": "POST",
                    "Access-Control-Request-Headers": "Content-Type",
                },
            )
            assert ("access-control-allow-origin" in response.headers) is allowed


def test_research_empty_state_and_independent_projects(client):
    projects = client.get("/api/v1/research/projects").json()["projects"]
    assert [project["project_id"] for project in projects] == ["viguard", "lab03"]
    for project in projects:
        response = client.get(f"/api/v1/research/{project['project_id']}/overview")
        assert response.json()["status"] == "not_ready"
        assert response.json()["summary"] is None
    assert client.get("/api/v1/research/unknown/overview").status_code == 404


def test_research_loader_requires_provenance(tmp_path):
    folder = tmp_path / "lab03"
    folder.mkdir()
    artifact = folder / "research.json"
    valid = json.loads((Path(__file__).parent / "fixtures/research-viguard.json").read_text())
    valid["project_id"] = "lab03"
    with TestClient(create_app(Settings(research_artifact_path=tmp_path))) as client:
        artifact.write_text(json.dumps(valid), encoding="utf-8")
        assert client.get("/api/v1/research/lab03/overview").json()["summary"] == valid["summary"]
        for content in ("broken-json", json.dumps({**valid, "source_ids": []}), "x" * 1048577):
            artifact.write_text(content, encoding="utf-8")
            response = client.get("/api/v1/research/lab03/overview")
            assert response.status_code == 503
            assert response.json()["error"]["code"] == "ARTIFACT_INVALID"


class FixtureEngine:
    """TEST ONLY: never registered by production create_app()."""

    def __init__(self, engine_id, label="test-native-label", delay=0, fail=False, partial=False):
        self.engine_id, self.label = engine_id, label
        self.delay, self.fail, self.partial = delay, fail, partial
        self.received = None
        self.cancelled = False

    def get_info(self):
        return EngineInfo(
            engine_id=self.engine_id,
            name="TEST ONLY",
            version="test-v1",
            ready=True,
            mode="live",
            reason=None,
            capabilities=[],
            taxonomy_version="test-native",
            labels=[self.label],
        )

    def is_ready(self):
        return True

    async def analyze(self, request):
        self.received = request
        try:
            await asyncio.sleep(self.delay)
        except asyncio.CancelledError:
            self.cancelled = True
            raise
        if self.fail:
            raise RuntimeError("private SMS / provider-token must never escape")
        return AnalysisResult(
            analysis_id="test-only",
            engine_id=self.engine_id,
            engine_version="test-v1",
            status="partial" if self.partial else "completed",
            prediction=Prediction(label=self.label, scores=None, taxonomy_version="test-native"),
            explanation=None,
            evidence=[],
            execution_trace=[],
            latency_ms=0,
            warnings=[],
        )


@pytest.mark.parametrize("other", [SmishXAgentAdapter(), FixtureEngine("smishx-agent", fail=True)])
def test_compare_keeps_success_when_other_engine_fails(other, caplog):
    registry = EngineRegistry([FixtureEngine("viguard-ml"), other])
    with TestClient(create_app(Settings(), registry)) as client:
        response = client.post("/api/v1/compare", json={"text": "fiction"})
    assert response.status_code == 200
    assert response.json()["status"] == "partial"
    assert response.json()["engines"][0]["result"]["prediction"]["label"] == "test-native-label"
    assert response.json()["engines"][1]["status"] == "error"
    assert "provider-token" not in response.text + caplog.text


def test_unicode_and_options_pass_unchanged_and_taxonomies_stay_native():
    ml, agent = FixtureEngine("viguard-ml", "test-ml"), FixtureEngine("smishx-agent", "test-agent")
    text = "  Tiếng Việt e\u0301 😀\n" + "😀" * 4982  # Exactly 5,000 Unicode codepoints.
    assert len(text) == 5000
    with TestClient(create_app(Settings(), EngineRegistry([ml, agent]))) as client:
        response = client.post(
            "/api/v1/compare",
            json={
                "text": text,
                "options": {"include_explanation": False},
            },
        )
    assert response.status_code == 200
    assert response.json()["status"] == "completed"
    assert [item["result"]["prediction"]["label"] for item in response.json()["engines"]] == [
        "test-ml",
        "test-agent",
    ]
    assert ml.received.text == agent.received.text == text
    assert ml.received.options.include_explanation is False


def test_partial_engine_result_remains_partial():
    registry = EngineRegistry(
        [FixtureEngine("viguard-ml", partial=True), FixtureEngine("smishx-agent")]
    )
    with TestClient(create_app(Settings(), registry)) as client:
        response = client.post("/api/v1/compare", json={"text": "fiction"})
    assert response.json()["status"] == "partial"


def test_timeout_cancels_engine_and_preserves_other_result():
    slow = FixtureEngine("smishx-agent", delay=10)
    registry = EngineRegistry([FixtureEngine("viguard-ml"), slow])
    with TestClient(create_app(Settings(engine_timeout_seconds=0.02), registry)) as client:
        response = client.post("/api/v1/compare", json={"text": "fiction"})
        single = client.post(
            "/api/v1/analyze", json={"text": "fiction", "engine_id": "smishx-agent"}
        )
    assert response.json()["engines"][1]["error"]["code"] == "UPSTREAM_TIMEOUT"
    assert single.status_code == 504
    assert slow.cancelled


def test_capacity_and_cancellation_cleanup():
    async def scenario():
        slow = FixtureEngine("viguard-ml", delay=10)
        service = AnalysisService(EngineRegistry([slow]), Settings(max_concurrent_analyses=1))
        request = MessageRequest(text="fiction")
        task = asyncio.create_task(service.analyze_message("viguard-ml", request))
        await asyncio.sleep(0)
        with pytest.raises(ServiceError) as error:
            await service.analyze_message("viguard-ml", request)
        assert error.value.response.error.code == ErrorCode.RATE_LIMITED
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task
        assert slow.cancelled and service._active == 0
        slow.delay = 0
        assert (await service.analyze_message("viguard-ml", request)).status == "completed"

    asyncio.run(scenario())


def test_duplicate_registry_rejected():
    with pytest.raises(ValueError, match="Duplicate"):
        EngineRegistry([ViGuardMLAdapter(), ViGuardMLAdapter()])


def test_unexpected_errors_are_sanitized_before_server_logging(caplog):
    app = create_app(Settings())

    @app.get("/test-only-failure")
    async def fail():
        raise RuntimeError("private SMS / provider-token must not reach logs")

    with TestClient(app) as client:
        response = client.get("/test-only-failure")
    assert response.status_code == 500
    assert response.json()["error"]["code"] == "INTERNAL_ERROR"
    assert "provider-token" not in response.text + caplog.text


def test_openapi_snapshot_and_error_contracts():
    schema = create_app(Settings()).openapi()
    snapshot = Path(__file__).resolve().parents[1] / "openapi.json"
    assert schema == json.loads(snapshot.read_text(encoding="utf-8"))
    responses = schema["paths"]["/api/v1/analyze"]["post"]["responses"]
    assert responses["422"]["content"]["application/json"]["schema"]["$ref"].endswith(
        "ErrorResponse"
    )
    compare = schema["paths"]["/api/v1/compare"]["post"]["responses"]
    assert compare["503"]["content"]["application/json"]["schema"]["$ref"].endswith(
        "CompareResponse"
    )
