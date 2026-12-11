"""SmishX engine adapter: forwards one SMS to the separately-run SmishX live worker, or replays
a reviewed recorded run (exact message match) when the worker is offline.

Nothing here invents data: labels, evidence and execution steps are mapped one-to-one from the
worker's real response. The SMS text and the worker token are never logged or echoed.
"""

import asyncio
import hashlib
import json
import socket
import threading
import time
import urllib.error
import urllib.request
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, ValidationError

from app.config import Settings
from app.contracts import (
    AnalysisResult,
    EngineInfo,
    ErrorCode,
    EvidenceItem,
    ExecutionStep,
    Explanation,
    MessageRequest,
    Prediction,
    Provenance,
)
from app.errors import ServiceError

ENGINE_ID = "smishx-agent"
WORKER_MAX_TEXT = 1000  # the worker rejects longer SMS
TAXONOMY = "smishx-worker/binary-category-v1"
LABELS = ["legitimate", "phishing_or_spam"]
HEALTH_TIMEOUT = 1.5
MAX_RESPONSE_BYTES = 512 * 1024
MAX_RECORDED_FILES = 200
MAX_RECORDED_BYTES = 512 * 1024
NO_RECORDED_MESSAGE = (
    "The live agent is offline and no reviewed recorded run exists for this exact message."
)
REPLAY_WARNING = "Replayed from a recorded run; the live agent was not executed for this request."


class _Model(BaseModel):
    # Tolerate additive worker fields, but every field we read is type-checked.
    model_config = ConfigDict(extra="ignore")


class WStep(_Model):
    name: str
    source: str
    status: Literal["ok", "failed", "skipped"]
    summary: str
    latency_ms: float
    evidence_ids: list[str]


class WEvidence(_Model):
    id: str
    kind: str
    source: str
    status: Literal["ok", "failed", "skipped"]
    summary: str


class WVerdict(_Model):
    label: Literal["phishing_or_spam", "legitimate"] | None = None
    explanation: str | None = None
    user_explanation: str | None = None
    advice: str | None = None


class WMeta(_Model):
    run_id: str
    model: str
    endpoint_host: str
    code_commit: str
    timestamp_utc: str
    total_latency_ms: float
    deviations: list[str]
    comparable_to_paper: bool


class WorkerResponse(_Model):
    status: Literal["ok", "degraded", "failed"]
    verdict: WVerdict
    steps: list[WStep]
    evidence: list[WEvidence]
    metadata: WMeta


def message_hash(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def map_worker_result(
    worker: WorkerResponse, source: Literal["live", "recorded"], include_explanation: bool
) -> AnalysisResult:
    verdict = worker.verdict
    prediction = (
        Prediction(label=verdict.label, scores=None, taxonomy_version=TAXONOMY)
        if verdict.label
        else None
    )
    explanation = None
    if include_explanation and verdict.label:
        summary = verdict.user_explanation or verdict.explanation
        if summary:
            advice = verdict.advice.strip() if verdict.advice else ""
            explanation = Explanation(
                summary=summary,
                advice=[advice] if advice and advice.lower() != "non" else [],
                method=f"LLM agent pipeline ({worker.metadata.model}); text produced by the model",
            )
    evidence_status = {"ok": "available", "failed": "error", "skipped": "unavailable"}
    trace = []
    for index, step in enumerate(worker.steps, start=1):
        text = step.summary.lower()
        timed_out = step.status == "failed" and ("timed out" in text or text == "timeout")
        trace.append(
            ExecutionStep(
                id=f"step-{index}",
                name=step.name,
                source=step.source,
                status="timeout"
                if timed_out
                else {"ok": "completed", "failed": "failed", "skipped": "skipped"}[step.status],
                summary=step.summary,
                latency_ms=max(step.latency_ms, 0),
                evidence_ids=step.evidence_ids,
            )
        )
    warnings = list(worker.metadata.deviations)
    if source == "recorded":
        warnings.insert(0, REPLAY_WARNING)
    return AnalysisResult(
        analysis_id=worker.metadata.run_id,
        engine_id=ENGINE_ID,
        engine_version=f"smishx-worker@{worker.metadata.code_commit}",
        status="completed" if worker.status == "ok" and prediction else "partial",
        prediction=prediction,
        explanation=explanation,
        evidence=[
            EvidenceItem(
                id=item.id,
                kind=item.kind,
                source=item.source,
                status=evidence_status[item.status],
                summary=item.summary,
            )
            for item in worker.evidence
        ],
        execution_trace=trace,
        latency_ms=max(worker.metadata.total_latency_ms, 0),
        warnings=warnings,
        provenance=Provenance(
            source=source,
            model=worker.metadata.model,
            endpoint_host=worker.metadata.endpoint_host,
            code_commit=worker.metadata.code_commit,
            run_at=worker.metadata.timestamp_utc,
            comparable_to_paper=worker.metadata.comparable_to_paper,
        ),
    )


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *_args, **_kwargs):  # never forward the bearer token elsewhere
        return None


class WorkerUnreachable(Exception):
    pass


class WorkerTimeout(Exception):
    pass


@dataclass
class _Health:
    checked_at: float
    ok: bool
    commit: str | None = None


class SmishXWorkerEngine:
    def __init__(self, settings: Settings):
        self._url = settings.smishx_worker_url
        self._token = settings.smishx_worker_token
        self._recorded_path = settings.smishx_recorded_runs_path
        self._ttl = settings.smishx_health_ttl_seconds
        self.timeout_seconds = settings.smishx_timeout_seconds
        self._opener = urllib.request.build_opener(_NoRedirect)
        self._lock = threading.Lock()
        self._health: _Health | None = None
        self._refreshing = False
        self._recorded_cache: tuple[float, tuple, dict[str, WorkerResponse]] | None = None

    # ---- worker transport -------------------------------------------------------------
    def _request(self, method: str, path: str, body: dict | None, timeout: float):
        if self._url is None:
            raise WorkerUnreachable
        data = json.dumps(body).encode() if body is not None else None
        request = urllib.request.Request(  # noqa: S310 - scheme validated in Settings
            f"{self._url}{path}",
            data=data,
            method=method,
            headers={
                "Authorization": f"Bearer {self._token}",
                "Content-Type": "application/json",
                "Accept": "application/json",
            },
        )
        try:
            with self._opener.open(request, timeout=timeout) as response:
                status, raw = response.status, response.read(MAX_RESPONSE_BYTES + 1)
        except urllib.error.HTTPError as error:
            status, raw = error.code, error.read(MAX_RESPONSE_BYTES + 1)
        except TimeoutError:
            raise WorkerTimeout from None
        except urllib.error.URLError as error:
            if isinstance(error.reason, (TimeoutError, socket.timeout)):
                raise WorkerTimeout from None
            raise WorkerUnreachable from None
        except OSError:
            raise WorkerUnreachable from None
        if len(raw) > MAX_RESPONSE_BYTES:
            raise ValueError("oversized worker response")
        try:
            return status, json.loads(raw) if raw else None
        except ValueError:
            return status, None

    # ---- readiness --------------------------------------------------------------------
    def _probe(self) -> _Health:
        health = _Health(time.monotonic(), False)
        if self._url is not None:
            try:
                status, body = self._request("GET", "/health", None, HEALTH_TIMEOUT)
                if status == 200 and isinstance(body, dict) and body.get("status") == "ok":
                    # Without the right token the worker answers only {"status": "ok"}; analysis
                    # would then fail with 401, so that is treated as not ready.
                    health = _Health(health.checked_at, "model" in body, body.get("code_commit"))
            except (WorkerUnreachable, WorkerTimeout, ValueError):
                pass
        return health

    def _refresh(self) -> None:
        health = self._probe()
        with self._lock:
            self._health = health
            self._refreshing = False

    def _check_health(self, fresh: bool = False) -> _Health:
        """Cached health. The first call (and `fresh=True`, used off the event loop) probes
        synchronously; otherwise a stale value is returned at once while a background thread
        refreshes it, so an unreachable worker never stalls the event loop."""
        with self._lock:
            current = self._health
            stale = current is None or time.monotonic() - current.checked_at >= self._ttl
            if not stale:
                return current
            if current is not None and not fresh:
                if not self._refreshing:
                    self._refreshing = True
                    threading.Thread(target=self._refresh, daemon=True).start()
                return current
        health = self._probe()
        with self._lock:
            self._health = health
        return health

    def _recorded(self) -> dict[str, WorkerResponse]:
        if self._recorded_path is None:
            return {}
        now = time.monotonic()
        if self._recorded_cache and now - self._recorded_cache[0] < self._ttl:
            return self._recorded_cache[2]
        try:
            files = []
            for entry in sorted(self._recorded_path.iterdir()):
                stat = entry.lstat()
                if entry.suffix == ".json" and entry.is_file() and not entry.is_symlink():
                    files.append((entry, stat))
        except OSError:
            files = []
        files = files[:MAX_RECORDED_FILES]
        signature = tuple((entry.name, stat.st_mtime_ns, stat.st_size) for entry, stat in files)
        if self._recorded_cache and self._recorded_cache[1] == signature:
            self._recorded_cache = (now, signature, self._recorded_cache[2])
            return self._recorded_cache[2]
        runs: dict[str, WorkerResponse] = {}
        for entry, stat in files:
            if stat.st_size > MAX_RECORDED_BYTES:
                continue
            try:
                doc = json.loads(Path(entry).read_text(encoding="utf-8"))
                if doc.get("approved_by_user") is not True or not isinstance(doc.get("sms"), str):
                    continue
                result = WorkerResponse.model_validate(doc["result"])
            except (OSError, ValueError, ValidationError, AttributeError, KeyError, TypeError):
                continue
            if result.status == "failed" or result.verdict.label is None:
                continue
            # Only the hash of the SMS is kept in memory.
            runs[message_hash(doc["sms"])] = result
        self._recorded_cache = (now, signature, runs)
        return runs

    def is_ready(self) -> bool:
        return self._check_health().ok or bool(self._recorded())

    def get_info(self) -> EngineInfo:
        health = self._check_health()
        recorded = bool(self._recorded())
        if health.ok:
            mode, reason = "live", None
        elif recorded:
            mode = "recorded"
            reason = (
                "The live agent is offline. "
                "Only messages with a reviewed recorded run can be replayed."
            )
        else:
            mode, reason = (
                "not_ready",
                "The SmishX worker is not reachable and no recorded runs exist.",
            )
        return EngineInfo(
            engine_id=ENGINE_ID,
            name="SmishX Agent",
            version=f"smishx-worker@{health.commit}" if health.ok and health.commit else None,
            ready=mode != "not_ready",
            mode=mode,
            reason=reason,
            capabilities=["agent_analysis"],
            taxonomy_version=TAXONOMY,
            labels=LABELS,
            max_text_codepoints=WORKER_MAX_TEXT,
        )

    # ---- analysis ---------------------------------------------------------------------
    def _replay(self, text: str, include_explanation: bool) -> AnalysisResult:
        run = self._recorded().get(message_hash(text))
        if run is None:
            if self._recorded():
                raise ServiceError(ErrorCode.MODEL_NOT_READY, 503, ENGINE_ID, NO_RECORDED_MESSAGE)
            raise ServiceError(ErrorCode.MODEL_NOT_READY, 503, ENGINE_ID)
        return map_worker_result(run, "recorded", include_explanation)

    async def analyze(self, request: MessageRequest) -> AnalysisResult:
        if len(request.text) > WORKER_MAX_TEXT:
            raise ServiceError(ErrorCode.INVALID_REQUEST, 422, ENGINE_ID)
        include = request.options.include_explanation
        if not (await asyncio.to_thread(self._check_health, True)).ok:
            return self._replay(request.text, include)
        try:
            status, body = await asyncio.to_thread(
                self._request, "POST", "/analyze", {"text": request.text}, self.timeout_seconds + 5
            )
        except WorkerUnreachable:
            with self._lock:
                self._health = None  # probe again next time instead of trusting the cache
            return self._replay(request.text, include)
        except WorkerTimeout:
            raise ServiceError(ErrorCode.UPSTREAM_TIMEOUT, 504, ENGINE_ID) from None
        except ValueError:
            raise ServiceError(ErrorCode.UPSTREAM_FAILURE, 502, ENGINE_ID) from None
        if status == 429:
            raise ServiceError(ErrorCode.RATE_LIMITED, 429, ENGINE_ID)
        if status in (413, 422):
            raise ServiceError(ErrorCode.INVALID_REQUEST, 422, ENGINE_ID)
        if status == 504:
            raise ServiceError(ErrorCode.UPSTREAM_TIMEOUT, 504, ENGINE_ID)
        if status != 200:  # includes 401 (bad token), 502 (no valid verdict), 5xx
            raise ServiceError(ErrorCode.UPSTREAM_FAILURE, 502, ENGINE_ID)
        try:
            worker = WorkerResponse.model_validate(body)
            return map_worker_result(worker, "live", include)
        except (ValidationError, ValueError):
            raise ServiceError(ErrorCode.UPSTREAM_FAILURE, 502, ENGINE_ID) from None
