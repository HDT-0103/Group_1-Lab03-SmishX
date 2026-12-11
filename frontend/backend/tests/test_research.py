import copy
import json
import subprocess
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from app.research import MAX_ARTIFACT_BYTES, load_report
from app.research_contracts import ResearchArtifact


@pytest.fixture
def document():
    return json.loads((Path(__file__).parent / "fixtures/research-viguard.json").read_text())


def write_release(root, document):
    folder = root / document["project_id"]
    folder.mkdir(exist_ok=True)
    artifact = folder / "research.json"
    artifact.write_text(json.dumps(document), encoding="utf-8")
    return artifact


def test_valid_report_overview_and_no_arbitrary_download(tmp_path, document):
    write_release(tmp_path, document)
    with TestClient(create_app(Settings(research_artifact_path=tmp_path))) as client:
        response = client.get("/api/v1/research/viguard/report")
        assert response.status_code == 200
        assert response.json()["artifact"]["artifact_version"] == "RESEARCH_TEST_ONLY_2026"
        assert response.json()["artifact"]["datasets"][0]["duplicates"] == 0
        assert response.headers["cache-control"] == "no-store"
        assert (
            client.get("/api/v1/research/viguard/overview").json()["summary"] == document["summary"]
        )
        assert client.get("/api/v1/research/lab03/report").json()["artifact"] is None
        for path in [
            "/api/v1/research/unknown/report",
            "/api/v1/research/viguard/research.json",
            "/api/v1/research/%2e%2e%2fsecret/report",
        ]:
            assert client.get(path).status_code == 404


@pytest.mark.parametrize(
    "mutation",
    [
        lambda d: d.update(schema_version="0"),
        lambda d: d["release"].update(permission="unapproved"),
        lambda d: d["release"].update(reviewed_at="2026-99-99"),
        lambda d: d.update(raw_sms=["PRIVATE_SENTINEL"]),
        lambda d: d["citations"][0].update(url="javascript:alert(1)"),
        lambda d: d["citations"][0].update(url="file:///private"),
        lambda d: d["sections"][0].update(source_ids=["missing"]),
        lambda d: d["evaluations"][0].update(dataset_id="missing"),
        lambda d: d["evaluations"][0]["metrics"][1].update(averaging="per_class"),
        lambda d: d["evaluations"][0]["results"][0]["scores"][0].update(value=1.01),
        lambda d: d["evaluations"][0]["results"][0]["scores"][0].update(value=float("nan")),
        lambda d: d["evaluations"][0]["results"][0].update(model_id="missing"),
        lambda d: d["evaluations"][0].update(origin="paper"),
        lambda d: d["evaluations"][0]["results"][0]["confusion_matrix"].update(
            orientation="reversed"
        ),
        lambda d: d["evaluations"][0]["results"][0]["confusion_matrix"].update(counts=[[12]]),
        lambda d: d["evaluations"][0]["results"][0]["confusion_matrix"]["counts"][0].__setitem__(
            0, -1
        ),
        lambda d: d["models"][0].update(labels=["Safe", "Safe"]),
        lambda d: d["distributions"][0]["bins"][0].update(count=4),
        lambda d: d["datasets"][0].update(size=10),
        lambda d: d["error_analysis"][0].update(model_id="missing"),
    ],
)
def test_invalid_artifact_fails_closed(tmp_path, document, mutation):
    mutation(document)
    write_release(tmp_path, document)
    with TestClient(create_app(Settings(research_artifact_path=tmp_path))) as client:
        response = client.get("/api/v1/research/viguard/report")
        assert response.status_code == 503
        assert response.json()["error"]["code"] == "ARTIFACT_INVALID"
        assert "PRIVATE_SENTINEL" not in response.text
        assert "TEST ONLY" not in response.text


def test_malformed_oversize_duplicate_keys_and_project_mismatch(tmp_path, document):
    artifact = write_release(tmp_path, document)
    with TestClient(create_app(Settings(research_artifact_path=tmp_path))) as client:
        for content in [
            b"broken",
            b"x" * (MAX_ARTIFACT_BYTES + 1),
            b'{"project_id":"viguard","project_id":"lab03"}',
            b"\xff",
        ]:
            artifact.write_bytes(content)
            assert client.get("/api/v1/research/viguard/report").status_code == 503
        other = copy.deepcopy(document)
        other["project_id"] = "lab03"
        artifact.write_text(json.dumps(other))
        assert client.get("/api/v1/research/viguard/report").status_code == 503


def test_missing_and_legacy_unversioned_exports_are_not_imported(tmp_path):
    (tmp_path / "viguard").mkdir()
    (tmp_path / "viguard/overview.json").write_text('{"summary":"unapproved legacy"}')
    assert load_report(tmp_path, "viguard").status == "not_ready"
    assert load_report(None, "lab03").artifact is None


def test_symlink_escape_is_rejected(tmp_path, document):
    outside = tmp_path / "outside"
    outside.mkdir()
    (outside / "research.json").write_text(json.dumps(document))
    root = tmp_path / "release"
    root.mkdir()
    try:
        (root / "viguard").symlink_to(outside, target_is_directory=True)
    except OSError:
        pytest.skip("Symlink creation unavailable on this Windows account.")
    with TestClient(create_app(Settings(research_artifact_path=root))) as client:
        assert client.get("/api/v1/research/viguard/report").status_code == 503


def test_schema_and_independent_native_taxonomy(document):
    document["project_id"] = "lab03"
    for model in document["models"]:
        model["labels"] = ["native-a", "native-b", "native-c"]
    document["evaluations"][0]["results"][0]["confusion_matrix"]["labels"] = [
        "native-c",
        "native-a",
        "native-b",
    ]
    assert ResearchArtifact.model_validate(document).models[0].labels[0] == "native-a"
    assert ResearchArtifact.model_json_schema()["additionalProperties"] is False


def test_handoff_cli_schema_and_validation(tmp_path, document):
    script = Path(__file__).parents[1] / "scripts/validate_research.py"
    schema = subprocess.run(
        [sys.executable, str(script), "--schema"], capture_output=True, check=True
    )
    assert json.loads(schema.stdout)["title"] == "ResearchArtifact"
    write_release(tmp_path, document)
    result = subprocess.run(
        [sys.executable, str(script), "--root", str(tmp_path), "--project", "viguard"],
        capture_output=True,
    )
    assert result.returncode == 0 and b"PASS:" in result.stdout
    (tmp_path / "viguard/research.json").write_text("PRIVATE_SENTINEL")
    result = subprocess.run(
        [sys.executable, str(script), "--root", str(tmp_path), "--project", "viguard"],
        capture_output=True,
    )
    assert result.returncode != 0 and b"PRIVATE_SENTINEL" not in result.stderr


@pytest.mark.skipif(sys.platform != "win32", reason="Windows junction containment")
def test_windows_junction_escape_is_rejected(tmp_path, document):
    outside = tmp_path / "outside-junction"
    outside.mkdir()
    (outside / "research.json").write_text(json.dumps(document))
    root = tmp_path / "release-junction"
    root.mkdir()
    result = subprocess.run(
        ["cmd.exe", "/c", "mklink", "/J", str(root / "viguard"), str(outside)],
        capture_output=True,
        creationflags=subprocess.CREATE_NO_WINDOW,
    )
    assert result.returncode == 0, "Could not create junction in isolated test directory."
    with TestClient(create_app(Settings(research_artifact_path=root))) as client:
        response = client.get("/api/v1/research/viguard/report")
        assert response.status_code == 503
        assert response.json()["error"]["code"] == "ARTIFACT_INVALID"
