"""Production serving/security regressions; all input/build content is synthetic."""

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app


@pytest.fixture
def build(tmp_path):
    (tmp_path / "assets").mkdir()
    (tmp_path / "licenses").mkdir()
    (tmp_path / "index.html").write_text("<html>TEST ONLY BUILD</html>", encoding="utf-8")
    (tmp_path / "assets" / "app.js").write_text("/* TEST ONLY */", encoding="utf-8")
    return tmp_path


@pytest.fixture
def production(build):
    with TestClient(create_app(Settings(production=True, frontend_dist_path=build))) as client:
        yield client


@pytest.mark.parametrize(
    "path",
    [
        "/",
        "/scanner",
        "/check",
        "/investigation",
        "/research",
        "/research/viguard",
        "/research/lab03",
    ],
)
def test_direct_document_navigation_and_head(production, path):
    response = production.get(path)
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/html")
    assert "TEST ONLY BUILD" in response.text
    assert production.head(path).status_code == 200


@pytest.mark.parametrize(
    "path",
    [
        "/api",
        "/api/v1",
        "/api/v1/missing",
        "/api/v2/health",
        "/assets/missing.js",
        "/assets/app.js.map",
        "/licenses/missing.txt",
        "/index.html",
        "/.env",
        "/app/main.py",
        "/src/main.tsx",
        "/docs",
        "/redoc",
        "/openapi.json",
        "/__motion",
        "/missing.png",
        "/assets/%2e%2e/app/main.py",
        "/assets/%2e%2e/index.html",
    ],
)
def test_non_documents_never_fall_back_to_html(production, path):
    response = production.get(path)
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "NOT_FOUND"
    assert "TEST ONLY BUILD" not in response.text


def test_assets_api_and_headers(production):
    asset = production.get("/assets/app.js")
    assert asset.status_code == 200
    assert "javascript" in asset.headers["content-type"]
    response = production.get("/api/v1/health", headers={"Origin": "https://untrusted.example"})
    assert response.json() == {"status": "ok", "api_version": "v1"}
    assert "access-control-allow-origin" not in response.headers
    for path in ("/scanner", "/assets/app.js", "/api/v1/missing"):
        headers = production.get(path).headers
        assert headers["cache-control"] == "no-store"
        assert headers["x-content-type-options"] == "nosniff"
        assert headers["referrer-policy"] == "no-referrer"
        assert headers["x-frame-options"] == "DENY"
        assert "frame-ancestors 'none'" in headers["content-security-policy"]
        assert "script-src 'self';" in headers["content-security-policy"]
        assert "max-age=" in headers["strict-transport-security"]


def test_public_engines_and_research_remain_unavailable(production):
    assert all(not item["ready"] for item in production.get("/api/v1/engines").json()["engines"])
    for engine in ("viguard-ml", "smishx-agent"):
        response = production.post(
            "/api/v1/analyze", json={"engine_id": engine, "text": "TEST ONLY synthetic message"}
        )
        assert response.status_code == 503
        assert response.json()["error"]["code"] == "MODEL_NOT_READY"
        assert "prediction" not in response.json()
    for project in ("viguard", "lab03"):
        assert production.get(f"/api/v1/research/{project}/report").json()["status"] == "not_ready"


def test_oversized_and_invalid_input_remain_sanitized(production):
    response = production.post("/api/v1/compare", content=b"x" * 65537)
    assert response.status_code == 413
    assert response.json()["error"]["code"] == "REQUEST_TOO_LARGE"
    response = production.post("/api/v1/analyze", content='{"private-test-only":')
    assert response.status_code == 422
    assert "private-test-only" not in response.text
    assert production.post("/scanner").status_code == 405


def test_production_fails_closed_without_build_or_with_cors(build):
    with pytest.raises(ValueError):
        Settings(production=True)
    with pytest.raises(ValueError):
        Settings(
            production=True, frontend_dist_path=build, allowed_origins=("https://example.com",)
        )
    (build / "index.html").unlink()
    with pytest.raises(ValueError):
        create_app(Settings(production=True, frontend_dist_path=build))


def test_environment_and_development_defaults(monkeypatch, build):
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("FRONTEND_DIST_PATH", str(build))
    monkeypatch.delenv("ALLOWED_ORIGINS", raising=False)
    assert Settings.from_env().production
    monkeypatch.setenv("APP_ENV", "typo")
    with pytest.raises(ValueError):
        Settings.from_env()
    with TestClient(create_app(Settings())) as client:
        assert client.get("/openapi.json").status_code == 200
        assert client.get("/docs").status_code == 200
        assert client.get("/scanner").status_code == 404
