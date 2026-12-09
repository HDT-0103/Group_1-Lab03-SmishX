"""Version 1 wire contracts. Engine taxonomies remain independent."""

from enum import StrEnum
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, JsonValue, field_validator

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
    # Added with the SmishX async backend (P7.A); each maps one upstream failure class.
    UPSTREAM_AUTH = "UPSTREAM_AUTH"
    MODEL_UNAVAILABLE = "MODEL_UNAVAILABLE"
    UNKNOWN_MODEL = "UNKNOWN_MODEL"
    DAILY_LIMIT_REACHED = "DAILY_LIMIT_REACHED"
    QUEUE_FULL = "QUEUE_FULL"


class ErrorDetail(Contract):
    code: ErrorCode
    message: str
    # Omitted from the JSON body unless the upstream gave a wait time.
    retry_after_s: int | None = Field(default=None, ge=0, le=86400)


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


class ModelQuota(Contract):
    requests_per_day: int | None = None
    remaining_today_estimate: int | None = None
    resets_at: str | None = None


class ModelBenchmark(Contract):
    dataset: str | None = None
    n: int | None = None
    positive_class: str | None = None
    accuracy: float | None = None
    precision: float | None = None
    recall: float | None = None
    f1: float | None = None
    measured_with: str | None = None
    same_setup_as_served: bool | None = None


class ModelOption(Contract):
    """A selectable model of an async engine, as reported by the engine's own backend."""

    model_id: str
    display_name: str
    provider: str
    kind: Literal["api", "local"]
    capabilities: list[str]
    ready: bool
    status: Literal["available", "rate_limited", "unavailable"]
    reason: str | None
    quota: ModelQuota | None
    benchmark: ModelBenchmark | None
    data_notice: str | None


class EngineLimits(Contract):
    daily_jobs_limit: int
    daily_jobs_remaining: int
    resets_at: str | None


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
    # Async engines only (capability "async_analyses"); absent for ViGuard and the sync worker.
    default_model: str | None = None
    models: list[ModelOption] | None = None
    limits: EngineLimits | None = None


class HealthResponse(Contract):
    status: Literal["ok"] = "ok"
    api_version: Literal["v1"] = "v1"


class EnginesResponse(Contract):
    engines: list[EngineInfo]


class Prediction(Contract):
    label: str
    scores: dict[str, float] | None
    taxonomy_version: str
    brand_impersonated: str | None = None
    urls: list[str] | None = None


class Explanation(Contract):
    summary: str
    advice: list[str]
    method: str
    brief_reason: str | None = None
    detailed_report: str | None = None
    evidence_ids: list[str] | None = None


class EvidenceItem(Contract):
    id: str
    kind: str
    source: str
    status: Literal["available", "unavailable", "error"]
    summary: str | None
    url: str | None = None
    fed_to_model: bool | None = None
    data: dict[str, JsonValue] | None = None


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
    provider: str | None = None
    deviations: list[str] | None = None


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


AsyncStatus = Literal["pending", "running", "completed", "partial", "error"]


class AsyncAnalysisRequest(Contract):
    engine_id: str = Field(min_length=1, max_length=64, pattern=r"^[a-z0-9-]+$")
    text: str = Field(min_length=1, max_length=MAX_TEXT_CODEPOINTS)
    model: str | None = Field(
        default=None, min_length=1, max_length=64, pattern=r"^[A-Za-z0-9._:/-]+$"
    )

    @field_validator("text")
    @classmethod
    def validate_text(cls, value: str) -> str:
        if not value.strip() or any(0xD800 <= ord(char) <= 0xDFFF for char in value):
            raise ValueError("Expected non-blank Unicode text.")
        return value


class AsyncAnalysisCreated(Contract):
    analysis_id: str
    engine_id: str
    status: Literal["pending"]
    model: str
    queue_position: int | None
    poll_after_ms: int = Field(ge=0)
    created_at: str
    expires_at: str


class AsyncError(Contract):
    code: str
    message: str


class AsyncAnalysis(Contract):
    """Progress or result of one job on an async engine (SmishX backend contract v1, section 3).

    For `completed`/`partial` the prediction/explanation/evidence/trace fields are the same shapes
    as AnalysisResult (contract section 7). For `error` there is no prediction, ever.
    """

    analysis_id: str
    engine_id: str
    engine_version: str
    model: str
    status: AsyncStatus
    current_step: str | None
    queue_position: int | None
    poll_after_ms: int = Field(ge=0)
    created_at: str
    updated_at: str
    expires_at: str
    latency_ms: float | None = Field(ge=0)
    prediction: Prediction | None
    explanation: Explanation | None
    evidence: list[EvidenceItem]
    execution_trace: list[ExecutionStep]
    warnings: list[str]
    provenance: Provenance | None
    error: AsyncError | None


class AsyncAnalysisCancelled(Contract):
    analysis_id: str
    status: AsyncStatus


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
