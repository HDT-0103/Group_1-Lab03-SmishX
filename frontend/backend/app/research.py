import json
import stat
from pathlib import Path

from app.contracts import ErrorCode, ResearchOverview, ResearchProject
from app.errors import ServiceError
from app.research_contracts import ResearchArtifact, ResearchReport

MAX_ARTIFACT_BYTES = 1_048_576

PROJECTS = [
    ResearchProject(project_id="viguard", name="ViGuard ML", engine_id="viguard-ml"),
    ResearchProject(project_id="lab03", name="Lab03 SmishX", engine_id="smishx-agent"),
]


def _unique_keys(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("Duplicate JSON key.")
        result[key] = value
    return result


def load_report(root: Path | None, project_id: str) -> ResearchReport:
    if project_id not in {project.project_id for project in PROJECTS}:
        raise ServiceError(ErrorCode.NOT_FOUND, 404)
    empty = ResearchReport(project_id=project_id, status="not_ready", artifact=None)
    if root is None:
        return empty
    try:
        base = root.resolve()
        folder = base / project_id
        artifact = folder / "research.json"
        if (
            folder.is_symlink()
            or artifact.is_symlink()
            or not artifact.resolve().is_relative_to(base)
        ):
            raise ValueError("Artifact path outside release directory.")
        info = artifact.stat()
        if not stat.S_ISREG(info.st_mode) or info.st_size > MAX_ARTIFACT_BYTES:
            raise ValueError("Invalid artifact size or file type.")
        with artifact.open("rb") as handle:
            content = handle.read(MAX_ARTIFACT_BYTES + 1)
        if len(content) > MAX_ARTIFACT_BYTES:
            raise ValueError("Oversized artifact.")
        json.loads(content, object_pairs_hook=_unique_keys)
        document = ResearchArtifact.model_validate_json(content)
        if document.project_id != project_id:
            raise ValueError("Project mismatch.")
        return ResearchReport(project_id=project_id, status="available", artifact=document)
    except FileNotFoundError:
        return empty
    except (OSError, ValueError, RuntimeError, RecursionError):
        raise ServiceError(ErrorCode.ARTIFACT_INVALID, 503) from None


def load_overview(root: Path | None, project_id: str) -> ResearchOverview:
    report = load_report(root, project_id)
    document = report.artifact
    return ResearchOverview(
        project_id=project_id,
        status=report.status,
        source=", ".join(document.source_ids) if document else None,
        version=document.artifact_version if document else None,
        protocol=document.protocol if document else None,
        summary=document.summary if document else None,
    )
