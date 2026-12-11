"""SmishX async backend adapter (backend contract v1: `POST/GET/DELETE /v1/analyses`).

The web server is a thin, honest proxy. It never runs tools or an LLM itself, never invents a
label, and maps the upstream job one-to-one. Everything that comes from the upstream (including
strings derived from foreign web pages) is treated as untrusted data: type-checked, length-bounded
and stripped of control/bidi characters before it reaches the browser.

The SMS text, the client IP, the Bearer token and the client-id salt are never logged or echoed.
"""

import asyncio
import hashlib
import hmac
import re
import time
import unicodedata
import uuid
from collections import OrderedDict
from typing import Literal

import httpx
from pydantic import BaseModel, ConfigDict, ValidationError

from app.config import Settings
from app.contracts import (
    AsyncAnalysis,
    AsyncAnalysisCancelled,
    AsyncAnalysisCreated,
    AsyncError,
    EngineInfo,
    EngineLimits,
    ErrorCode,
    EvidenceItem,
    ExecutionStep,
    Explanation,
    MessageRequest,
    ModelBenchmark,
    ModelOption,
    ModelQuota,
    Prediction,
    Provenance,
)
from app.errors import ServiceError

ENGINE_ID = "smishx-agent"
BACKEND_MAX_TEXT = 1000
MAX_RESPONSE_BYTES = 512 * 1024
MIN_POLL_MS, MAX_POLL_MS = 500, 30_000
ANALYSIS_ID = re.compile(r"^an_[A-Za-z0-9_-]{6,64}$")
MODEL_ID = re.compile(r"^[A-Za-z0-9._:/-]{1,64}$")
MAX_OWNERS = 2048
ASYNC_CAPABILITY = "async_analyses"
ERROR_CODES = {
    "LLM_QUOTA_EXCEEDED",
    "LLM_PROVIDER_ERROR",
    "LLM_INVALID_OUTPUT",
    "DEADLINE_EXCEEDED",
    "CANCELLED",
    "INTERNAL",
}
UNREACHABLE = "The SmishX backend is not reachable."
ASYNC_ONLY = "This engine runs asynchronously; use POST /api/v1/analyses."
NOT_CHECKED = "The SmishX backend has not been checked yet."


# --------------------------------------------------------------------------------------------
# Untrusted-text hygiene
# --------------------------------------------------------------------------------------------
_BIDI = {*range(0x202A, 0x202F), *range(0x2066, 0x206A), 0x200E, 0x200F, 0x061C}


def clean_text(value: str, limit: int) -> str:
    """Drop control and bidi-override characters (keeping newline/tab) and bound the length."""
    kept = "".join(
        ch
        for ch in value
        if ch in "\n\t" or (ord(ch) not in _BIDI and unicodedata.category(ch) not in {"Cc", "Cs"})
    )
    return kept[:limit]


def clean_opt(value: str | None, limit: int) -> str | None:
    return None if value is None else clean_text(value, limit)


def clean_json(value, depth: int = 0):
    """Bounded copy of untrusted JSON: only plain scalars, lists and string-keyed objects."""
    if isinstance(value, str):
        return clean_text(value, 600)
    if value is None or isinstance(value, bool | int):
        return value
    if isinstance(value, float):
        return value if value == value and abs(value) != float("inf") else None
    if depth >= 4:
        return None
    if isinstance(value, list):
        return [clean_json(item, depth + 1) for item in value[:50]]
    if isinstance(value, dict):
        return {
            clean_text(str(key), 64): clean_json(item, depth + 1)
            for key, item in list(value.items())[:30]
        }
    return None


# --------------------------------------------------------------------------------------------
# Upstream (backend contract v1) wire models. Additive upstream fields are ignored; every field
# that is read is strictly type-checked.
# --------------------------------------------------------------------------------------------
class _W(BaseModel):
    model_config = ConfigDict(extra="ignore", strict=True)


class WLimits(_W):
    daily_jobs_limit: int
    daily_jobs_remaining: int
    resets_at: str | None = None


class WEngine(_W):
    engine_id: str
    name: str
    version: str
    taxonomy_version: str
    labels: list[str]
    capabilities: list[str]
    max_text_codepoints: int
    ready: bool
    mode: Literal["live", "recorded", "not_ready"]
    reason: str | None = None
    default_model: str | None = None
    limits: WLimits | None = None


class WQuota(_W):
    requests_per_day: int | None = None
    remaining_today_estimate: int | None = None
    resets_at: str | None = None


class WBenchmark(_W):
    dataset: str | None = None
    n: int | None = None
    positive_class: str | None = None
    accuracy: float | None = None
    precision: float | None = None
    recall: float | None = None
    f1: float | None = None
    measured_with: str | None = None
    same_setup_as_served: bool | None = None


class WModel(_W):
    model_id: str
    display_name: str
    provider: str
    kind: Literal["api", "local"]
    capabilities: list[str]
    ready: bool
    status: Literal["available", "rate_limited", "unavailable"]
    reason: str | None = None
    quota: WQuota | None = None
    benchmark: WBenchmark | None = None
    data_notice: str | None = None


class WModels(_W):
    default_model: str | None = None
    models: list[WModel]


class WCreated(_W):
    analysis_id: str
    status: Literal["pending"]
    model: str
    queue_position: int | None = None
    poll_after_ms: int
    created_at: str
    expires_at: str


class WDecision(_W):
    label: Literal["phishing_or_spam", "legitimate"]
    taxonomy_version: str
    scores: None = None
    brand_impersonated: str | None = None
    urls: list[str] = []


class WExplanation(_W):
    message: str | None = None
    brief_reason: str | None = None
    detailed_report: str | None = None
    evidence_ids: list[str] = []
    method: str = "smishx-llm-agent"


class WAdvice(_W):
    items: list[str] = []


class WEvidence(_W):
    id: str
    kind: str
    source: str
    status: Literal["available", "unavailable", "error"]
    url: str | None = None
    fed_to_model: bool = False
    summary: str
    data: dict | None = None


class WStep(_W):
    id: str
    name: str
    source: str
    status: Literal["completed", "failed", "skipped", "timeout"]
    summary: str
    latency_ms: float | None = None
    evidence_ids: list[str] = []


class WProvenance(_W):
    source: Literal["live", "recorded"]
    model: str | None = None
    provider: str | None = None
    endpoint_host: str | None = None
    code_commit: str | None = None
    run_at: str | None = None
    comparable_to_paper: bool
    deviations: list[str] = []


class WError(_W):
    code: str
    message: str


class WAnalysis(_W):
    analysis_id: str
    engine_id: str
    engine_version: str
    model: str
    status: Literal["pending", "running", "completed", "partial", "error"]
    current_step: str | None = None
    queue_position: int | None = None
    poll_after_ms: int
    created_at: str
    updated_at: str
    expires_at: str
    latency_ms: float | None = None
    decision: WDecision | None = None
    explanation: WExplanation | None = None
    advice: WAdvice | None = None
    evidence: list[WEvidence] = []
    execution_trace: list[WStep] = []
    warnings: list[str] = []
    provenance: WProvenance | None = None
    error: WError | None = None


class WCancelled(_W):
    analysis_id: str
    status: Literal["pending", "running", "completed", "partial", "error"]


class WErrorDetail(_W):
    code: str
    retry_after_s: int | None = None


class WErrorBody(_W):
    error: WErrorDetail


# --------------------------------------------------------------------------------------------
# Mapping to the web contract (backend contract section 7)
# --------------------------------------------------------------------------------------------
def _map_model(item: WModel) -> ModelOption:
    quota = item.quota
    bench = item.benchmark
    return ModelOption(
        model_id=clean_text(item.model_id, 64),
        display_name=clean_text(item.display_name, 80),
        provider=clean_text(item.provider, 64),
        kind=item.kind,
        capabilities=[clean_text(cap, 32) for cap in item.capabilities[:8]],
        ready=item.ready,
        status=item.status,
        reason=clean_opt(item.reason, 300),
        quota=ModelQuota(
            requests_per_day=quota.requests_per_day,
            remaining_today_estimate=quota.remaining_today_estimate,
            resets_at=clean_opt(quota.resets_at, 40),
        )
        if quota
        else None,
        benchmark=ModelBenchmark(
            dataset=clean_opt(bench.dataset, 160),
            n=bench.n,
            positive_class=clean_opt(bench.positive_class, 40),
            accuracy=bench.accuracy,
            precision=bench.precision,
            recall=bench.recall,
            f1=bench.f1,
            measured_with=clean_opt(bench.measured_with, 200),
            same_setup_as_served=bench.same_setup_as_served,
        )
        if bench
        else None,
        data_notice=clean_opt(item.data_notice, 300),
    )


def map_analysis(job: WAnalysis) -> AsyncAnalysis:
    """One-to-one mapping. Raises ValueError when the upstream breaks its own contract."""
    done = job.status in {"completed", "partial"}
    if done and job.decision is None:
        raise ValueError("completed job without a decision")
    if job.status == "error" and (job.error is None or job.decision is not None):
        raise ValueError("error job must carry an error and no decision")
    if job.status in {"pending", "running"} and job.decision is not None:
        raise ValueError("unfinished job must not carry a decision")
    decision = job.decision
    prediction = (
        Prediction(
            label=decision.label,
            scores=None,
            taxonomy_version=clean_text(decision.taxonomy_version, 64),
            brand_impersonated=clean_opt(decision.brand_impersonated, 120),
            urls=[clean_text(url, 2048) for url in decision.urls[:10]],
        )
        if decision
        else None
    )
    explanation = None
    if done and (job.explanation or job.advice):
        source = job.explanation or WExplanation()
        explanation = Explanation(
            # The model text is kept verbatim (English, per the paper prompt); it is null when the
            # explanation step failed, and the web does not substitute a default sentence.
            summary=clean_text(source.message or "", 4000),
            advice=[
                clean_text(item, 600) for item in (job.advice.items if job.advice else [])[:10]
            ],
            method=clean_text(source.method, 64),
            brief_reason=clean_opt(source.brief_reason, 600),
            detailed_report=clean_opt(source.detailed_report, 2000),
            evidence_ids=[clean_text(item, 32) for item in source.evidence_ids[:50]],
        )
    provenance = job.provenance
    return AsyncAnalysis(
        analysis_id=job.analysis_id,
        engine_id=ENGINE_ID,
        engine_version=clean_text(job.engine_version, 64),
        model=clean_text(job.model, 64),
        status=job.status,
        current_step=clean_opt(job.current_step, 64),
        queue_position=job.queue_position,
        poll_after_ms=min(max(job.poll_after_ms, MIN_POLL_MS), MAX_POLL_MS),
        created_at=clean_text(job.created_at, 40),
        updated_at=clean_text(job.updated_at, 40),
        expires_at=clean_text(job.expires_at, 40),
        latency_ms=None if job.latency_ms is None else max(job.latency_ms, 0),
        prediction=prediction,
        explanation=explanation,
        evidence=[
            EvidenceItem(
                id=clean_text(item.id, 32),
                kind=clean_text(item.kind, 48),
                source=clean_text(item.source, 64),
                status=item.status,
                summary=clean_text(item.summary, 600),
                url=clean_opt(item.url, 2048),
                fed_to_model=item.fed_to_model,
                data=clean_json(item.data) if item.data is not None else None,
            )
            for item in job.evidence[:100]
        ],
        execution_trace=[
            ExecutionStep(
                id=clean_text(step.id, 32),
                name=clean_text(step.name, 64),
                source=clean_text(step.source, 64),
                status=step.status,
                summary=clean_text(step.summary, 600),
                latency_ms=None if step.latency_ms is None else max(step.latency_ms, 0),
                evidence_ids=[clean_text(item, 32) for item in step.evidence_ids[:50]],
            )
            for step in job.execution_trace[:100]
        ],
        warnings=[clean_text(item, 300) for item in job.warnings[:30]],
        provenance=Provenance(
            source=provenance.source,
            model=clean_opt(provenance.model, 64),
            endpoint_host=clean_opt(provenance.endpoint_host, 120),
            code_commit=clean_opt(provenance.code_commit, 40),
            run_at=clean_opt(provenance.run_at, 40),
            comparable_to_paper=provenance.comparable_to_paper,
            provider=clean_opt(provenance.provider, 64),
            deviations=[clean_text(item, 300) for item in provenance.deviations[:30]],
        )
        if provenance
        else None,
        error=AsyncError(
            code=job.error.code if job.error.code in ERROR_CODES else "INTERNAL",
            message=clean_text(job.error.message, 300),
        )
        if job.error
        else None,
    )


# --------------------------------------------------------------------------------------------
# Transport
# --------------------------------------------------------------------------------------------
def client_id_for(salt: str, identity: str) -> str:
    """X-Client-Id = HMAC-SHA256(key=salt, msg=identity), 64 hex characters.

    `identity` is `sid:<random session cookie>` (primary) or `ip:<address>` (fallback when the
    browser sends no cookie). Neither is stored or logged."""
    return hmac.new(salt.encode(), identity.encode(), hashlib.sha256).hexdigest()


class SmishXBackendEngine:
    def __init__(self, settings: Settings, transport: httpx.AsyncBaseTransport | None = None):
        assert settings.smishx_backend_url and settings.smishx_backend_token
        assert settings.smishx_client_id_salt
        self._base = f"{settings.smishx_backend_url}/v1"
        self._token = settings.smishx_backend_token
        self._salt = settings.smishx_client_id_salt
        self._ttl = settings.smishx_health_ttl_seconds
        self._timeout = httpx.Timeout(
            settings.smishx_backend_timeout_seconds,
            connect=settings.smishx_backend_connect_timeout_seconds,
        )
        self._http = httpx.AsyncClient(
            transport=transport, follow_redirects=False, trust_env=False, timeout=self._timeout
        )
        self._info = self._not_ready(NOT_CHECKED)
        self._checked_at: float | None = None
        self._lock = asyncio.Lock()
        # analysis_id -> the X-Client-Id used at creation, so polling survives an IP change.
        self._owners: OrderedDict[str, str] = OrderedDict()

    # ---- identity ---------------------------------------------------------------------
    def client_id(self, identity: str) -> str:
        return client_id_for(self._salt, identity)

    # ---- transport --------------------------------------------------------------------
    async def _send(
        self,
        method: str,
        path: str,
        *,
        auth: bool = True,
        json: dict | None = None,
        client_id: str | None = None,
        idempotency_key: str | None = None,
    ) -> tuple[int, object, httpx.Headers]:
        headers = {"Accept": "application/json", "X-Request-ID": uuid.uuid4().hex}
        if auth:
            headers["Authorization"] = f"Bearer {self._token}"
        if client_id:
            headers["X-Client-Id"] = client_id
        if idempotency_key:
            headers["Idempotency-Key"] = idempotency_key
        try:
            async with self._http.stream(
                method, f"{self._base}{path}", json=json, headers=headers
            ) as response:
                raw = b""
                async for chunk in response.aiter_bytes():
                    raw += chunk
                    if len(raw) > MAX_RESPONSE_BYTES:
                        raise ServiceError(ErrorCode.UPSTREAM_FAILURE, 502, ENGINE_ID)
                status, response_headers = response.status_code, response.headers
        except ServiceError:
            raise
        except httpx.ConnectTimeout:
            raise ServiceError(ErrorCode.MODEL_NOT_READY, 503, ENGINE_ID, UNREACHABLE) from None
        except httpx.TimeoutException:
            raise ServiceError(ErrorCode.UPSTREAM_TIMEOUT, 504, ENGINE_ID) from None
        except httpx.TransportError:
            raise ServiceError(ErrorCode.MODEL_NOT_READY, 503, ENGINE_ID, UNREACHABLE) from None
        try:
            body = httpx.Response(status, content=raw).json() if raw else None
        except ValueError:
            body = None
        return status, body, response_headers

    @staticmethod
    def _fail(status: int, body: object, headers: httpx.Headers) -> ServiceError:
        """Map a non-2xx upstream answer to a fixed web error. Upstream text is never forwarded."""
        code, retry = None, None
        try:
            parsed = WErrorBody.model_validate(body)
            code, retry = parsed.error.code, parsed.error.retry_after_s
        except ValidationError:
            pass
        if retry is None:
            header = headers.get("retry-after", "")
            retry = int(header) if header.isdecimal() else None
        retry = None if retry is None else min(max(retry, 0), 86400)
        if status == 401:
            return ServiceError(ErrorCode.UPSTREAM_AUTH, 502, ENGINE_ID)
        if status == 404:
            return ServiceError(ErrorCode.NOT_FOUND, 404, ENGINE_ID)
        if status == 409:
            return ServiceError(ErrorCode.MODEL_UNAVAILABLE, 409, ENGINE_ID, retry_after_s=retry)
        if status == 413:
            return ServiceError(ErrorCode.REQUEST_TOO_LARGE, 413, ENGINE_ID)
        if status == 422:
            unknown = code == "UNKNOWN_MODEL"
            return ServiceError(
                ErrorCode.UNKNOWN_MODEL if unknown else ErrorCode.INVALID_REQUEST, 422, ENGINE_ID
            )
        if status == 429:
            daily = code == "DAILY_LIMIT_REACHED"
            return ServiceError(
                ErrorCode.DAILY_LIMIT_REACHED if daily else ErrorCode.RATE_LIMITED,
                429,
                ENGINE_ID,
                retry_after_s=retry,
            )
        if status == 503:
            if code == "QUEUE_FULL":
                return ServiceError(ErrorCode.QUEUE_FULL, 503, ENGINE_ID, retry_after_s=retry)
            return ServiceError(
                ErrorCode.MODEL_NOT_READY, 503, ENGINE_ID, UNREACHABLE, retry_after_s=retry
            )
        if status == 504:
            return ServiceError(ErrorCode.UPSTREAM_TIMEOUT, 504, ENGINE_ID)
        return ServiceError(ErrorCode.UPSTREAM_FAILURE, 502, ENGINE_ID)

    # ---- readiness / discovery --------------------------------------------------------
    @staticmethod
    def _not_ready(reason: str) -> EngineInfo:
        return EngineInfo(
            engine_id=ENGINE_ID,
            name="SmishX Agent",
            version=None,
            ready=False,
            mode="not_ready",
            reason=reason,
            capabilities=[ASYNC_CAPABILITY],
            taxonomy_version=None,
            labels=[],
            max_text_codepoints=BACKEND_MAX_TEXT,
        )

    async def _probe(self) -> EngineInfo:
        try:
            status, _body, _headers = await self._send("GET", "/health", auth=False)
            if status != 200:
                return self._not_ready(UNREACHABLE)
            (e_status, e_body, e_headers), (m_status, m_body, m_headers) = await asyncio.gather(
                self._send("GET", "/engine"), self._send("GET", "/models")
            )
        except ServiceError:
            return self._not_ready(UNREACHABLE)
        for status, body, headers in ((e_status, e_body, e_headers), (m_status, m_body, m_headers)):
            if status != 200:
                error = self._fail(status, body, headers)
                reason = (
                    "The SmishX backend rejected this service's credentials."
                    if error.response.error.code == ErrorCode.UPSTREAM_AUTH
                    else UNREACHABLE
                )
                return self._not_ready(reason)
        try:
            engine = WEngine.model_validate(e_body)
            models = WModels.model_validate(m_body)
        except ValidationError:
            return self._not_ready("The SmishX backend returned an unexpected discovery format.")
        if engine.engine_id != ENGINE_ID:
            return self._not_ready("The SmishX backend reported a different engine.")
        capabilities = [clean_text(item, 48) for item in engine.capabilities[:20]]
        ready = engine.ready and engine.mode != "not_ready"
        return EngineInfo(
            engine_id=ENGINE_ID,
            name=clean_text(engine.name, 80),
            version=clean_text(engine.version, 64),
            ready=ready,
            mode=engine.mode if ready else "not_ready",
            reason=clean_opt(engine.reason, 300) if not ready or engine.reason else None,
            capabilities=[*capabilities, ASYNC_CAPABILITY],
            taxonomy_version=clean_text(engine.taxonomy_version, 64),
            labels=[clean_text(item, 48) for item in engine.labels[:10]],
            max_text_codepoints=min(max(engine.max_text_codepoints, 1), BACKEND_MAX_TEXT),
            default_model=clean_opt(models.default_model or engine.default_model, 64),
            models=[_map_model(item) for item in models.models[:30]],
            limits=EngineLimits(
                daily_jobs_limit=engine.limits.daily_jobs_limit,
                daily_jobs_remaining=engine.limits.daily_jobs_remaining,
                resets_at=clean_opt(engine.limits.resets_at, 40),
            )
            if engine.limits
            else None,
        )

    async def refresh(self) -> None:
        async with self._lock:
            now = time.monotonic()
            if self._checked_at is not None and now - self._checked_at < self._ttl:
                return
            self._info = await self._probe()
            self._checked_at = time.monotonic()

    def get_info(self) -> EngineInfo:
        return self._info

    def is_ready(self) -> bool:
        return self._info.ready

    async def analyze(self, request: MessageRequest) -> object:  # sync path is not supported
        raise ServiceError(ErrorCode.INVALID_REQUEST, 422, ENGINE_ID, ASYNC_ONLY)

    # ---- async analyses ---------------------------------------------------------------
    def _remember(self, analysis_id: str, client_id: str) -> None:
        self._owners[analysis_id] = client_id
        self._owners.move_to_end(analysis_id)
        while len(self._owners) > MAX_OWNERS:
            self._owners.popitem(last=False)

    async def create(self, text: str, model: str | None, identity: str) -> AsyncAnalysisCreated:
        if len(text) > BACKEND_MAX_TEXT:
            raise ServiceError(ErrorCode.INVALID_REQUEST, 422, ENGINE_ID)
        if model is not None and not MODEL_ID.fullmatch(model):
            raise ServiceError(ErrorCode.UNKNOWN_MODEL, 422, ENGINE_ID)
        client_id = self.client_id(identity)
        body: dict = {"text": text}
        if model is not None:
            body["model"] = model
        status, payload, headers = await self._send(
            "POST",
            "/analyses",
            json=body,
            client_id=client_id,
            idempotency_key=uuid.uuid4().hex,  # one key per user action; the web never retries
        )
        if status != 202:
            raise self._fail(status, payload, headers)
        try:
            created = WCreated.model_validate(payload)
        except ValidationError:
            raise ServiceError(ErrorCode.UPSTREAM_FAILURE, 502, ENGINE_ID) from None
        if not ANALYSIS_ID.fullmatch(created.analysis_id):
            raise ServiceError(ErrorCode.UPSTREAM_FAILURE, 502, ENGINE_ID)
        self._remember(created.analysis_id, client_id)
        return AsyncAnalysisCreated(
            analysis_id=created.analysis_id,
            engine_id=ENGINE_ID,
            status="pending",
            model=clean_text(created.model, 64),
            queue_position=created.queue_position,
            poll_after_ms=min(max(created.poll_after_ms, MIN_POLL_MS), MAX_POLL_MS),
            created_at=clean_text(created.created_at, 40),
            expires_at=clean_text(created.expires_at, 40),
        )

    def _owner(self, analysis_id: str, identity: str) -> str:
        if not ANALYSIS_ID.fullmatch(analysis_id):
            raise ServiceError(ErrorCode.NOT_FOUND, 404, ENGINE_ID)
        return self._owners.get(analysis_id) or self.client_id(identity)

    async def get(self, analysis_id: str, identity: str) -> AsyncAnalysis:
        client_id = self._owner(analysis_id, identity)
        status, payload, headers = await self._send(
            "GET", f"/analyses/{analysis_id}", client_id=client_id
        )
        if status != 200:
            raise self._fail(status, payload, headers)
        try:
            job = WAnalysis.model_validate(payload)
            if job.analysis_id != analysis_id or job.engine_id != ENGINE_ID:
                raise ValueError("identity mismatch")
            return map_analysis(job)
        except (ValidationError, ValueError):
            raise ServiceError(ErrorCode.UPSTREAM_FAILURE, 502, ENGINE_ID) from None

    async def cancel(self, analysis_id: str, identity: str) -> AsyncAnalysisCancelled:
        client_id = self._owner(analysis_id, identity)
        status, payload, headers = await self._send(
            "DELETE", f"/analyses/{analysis_id}", client_id=client_id
        )
        if status != 202:
            raise self._fail(status, payload, headers)
        try:
            cancelled = WCancelled.model_validate(payload)
        except ValidationError:
            raise ServiceError(ErrorCode.UPSTREAM_FAILURE, 502, ENGINE_ID) from None
        if cancelled.analysis_id != analysis_id:
            raise ServiceError(ErrorCode.UPSTREAM_FAILURE, 502, ENGINE_ID)
        return AsyncAnalysisCancelled(analysis_id=analysis_id, status=cancelled.status)

    async def aclose(self) -> None:
        await self._http.aclose()
