"""Version 1 wire contracts. Engine taxonomies remain independent."""

from enum import StrEnum
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

MAX_TEXT_CODEPOINTS = 5000


class Contract(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class ErrorCode(StrEnum):
    INVALID_REQUEST = "INVALID_REQUEST"
    ENGINE_NOT_FOUND = "ENGINE_NOT_FOUND"
    MODEL_NOT_READY = "MODEL_NOT_READY"
    UPSTREAM_TIMEOUT = "UPSTREAM_TIMEOUT"
    UPSTREAM_FAILURE = "UPSTREAM_FAILURE"
    RATE_LIMITED = "RATE_LIMITED"
    REQUEST_TOO_LARGE = "REQUEST_TOO_LARGE"
    NOT_FOUND = "NOT_FOUND"
    INTERNAL_ERROR = "INTERNAL_ERROR"
    ARTIFACT_INVALID = "ARTIFACT_INVALID"


class ErrorDetail(Contract):
    code: ErrorCode
    message: str


class ErrorResponse(Contract):
    error: ErrorDetail
    engine_id: str | None = None


class AnalysisOptions(Contract):
    include_explanation: bool = True


class MessageRequest(Contract):
    text: str = Field(min_length=1, max_length=MAX_TEXT_CODEPOINTS)
    options: AnalysisOptions = Field(default_factory=AnalysisOptions)

    @field_validator("text")
    @classmethod
    def validate_text(cls, value: str) -> str:
        # Validate without trimming or normalizing the engine input.
        if not value.strip() or any(0xD800 <= ord(char) <= 0xDFFF for char in value):
            raise ValueError("Expected non-blank Unicode text.")
        return value


class AnalysisRequest(MessageRequest):
    engine_id: str = Field(min_length=1, max_length=64, pattern=r"^[a-z0-9-]+$")


class EngineInfo(Contract):
    engine_id: str
    name: str
    version: str | None
    ready: bool
    mode: Literal["not_ready", "live", "recorded"]
    reason: str | None
    capabilities: list[str]
    taxonomy_version: str | None
    labels: list[str]
    max_text_codepoints: int = MAX_TEXT_CODEPOINTS


class HealthResponse(Contract):
    status: Literal["ok"] = "ok"
    api_version: Literal["v1"] = "v1"


class EnginesResponse(Contract):
    engines: list[EngineInfo]


class Prediction(Contract):
    label: str
    scores: dict[str, float] | None
    taxonomy_version: str


class Explanation(Contract):
    summary: str
    advice: list[str]
    method: str


class EvidenceItem(Contract):
    id: str
    kind: str
    source: str
    status: Literal["available", "unavailable", "error"]
    summary: str | None


class ExecutionStep(Contract):
    id: str
    name: str
    source: str
    status: Literal["completed", "failed", "skipped", "timeout"]
    summary: str | None
    latency_ms: float | None = Field(ge=0)
    evidence_ids: list[str]


class Provenance(Contract):
    """Where a result came from. Present only when the engine reports it (SmishX worker)."""

    source: Literal["live", "recorded"]
    model: str | None
    endpoint_host: str | None
    code_commit: str | None
    # When the worker produced the analysis; for a recorded replay this is the recording date.
    run_at: str | None
    # False whenever the LLM or tools differ from the paper setup (GPT-4o).
    comparable_to_paper: bool


class AnalysisResult(Contract):
    analysis_id: str
    engine_id: str
    engine_version: str
    status: Literal["completed", "partial"]
    prediction: Prediction | None
    explanation: Explanation | None
    evidence: list[EvidenceItem]
    execution_trace: list[ExecutionStep]
    latency_ms: float = Field(ge=0)
    warnings: list[str]
    provenance: Provenance | None = None


class EngineSuccess(Contract):
    engine_id: str
    status: Literal["completed", "partial"]
    result: AnalysisResult


class EngineFailure(Contract):
    engine_id: str
    status: Literal["error"] = "error"
    error: ErrorDetail


EngineOutcome = Annotated[EngineSuccess | EngineFailure, Field(discriminator="status")]


class CompareResponse(Contract):
    status: Literal["completed", "partial", "error"]
    engines: list[EngineOutcome]


class ResearchProject(Contract):
    project_id: str
    name: str
    engine_id: str


class ResearchProjectsResponse(Contract):
    projects: list[ResearchProject]


class ResearchOverview(Contract):
    project_id: str
    status: Literal["available", "not_ready"]
    source: str | None
    version: str | None
    protocol: str | None
    summary: str | None
