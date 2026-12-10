"""Asynchronous analysis jobs (B3): queue, worker lanes, cancel, TTL, limits, idempotency, cache.

Contract: docs/api-contract.md. This module holds jobs in memory only; nothing is written to
disk. The SMS text lives in the Job only until a worker picks it up.

Lanes: local models (Ollama on the VM) run one at a time; API models run in a small pool.
"""
import hashlib
import math
import hmac
import logging
import re
import secrets
import threading
import time
from collections import deque
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Callable, Deque, Dict, List, Optional, Tuple

from .recorder import Recorder
from .registry import ModelSpec, Registry
from .runner import run_analysis
from .schema import AnalysisResult
from .settings import Settings, settings_for_model

log = logging.getLogger("smishx.jobs")

PIPELINE_VERSION = "smishx-main-v1"     # part of the cache key; bump when the pipeline changes
CLIENT_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
IDEM_KEY_RE = re.compile(r"^[\x21-\x7e]{1,64}$")
TERMINAL = ("completed", "partial", "error")


class JobError(Exception):
    """A refusal that the HTTP layer turns into the contract's error body."""

    def __init__(self, status: int, code: str, message: str, retry_after_s: Optional[int] = None,
                 reason: Optional[str] = None):
        super().__init__(code)
        self.status, self.code, self.message = status, code, message
        self.retry_after_s, self.reason = retry_after_s, reason


def not_found() -> JobError:
    return JobError(404, "NOT_FOUND", "Analysis not found or expired")


@dataclass
class Limits:
    max_queue: int = 20                 # pending jobs over all lanes
    per_client: int = 5                 # jobs per client per window
    per_client_window_s: int = 600
    global_daily: int = 300             # jobs per UTC day for the whole service (cache hits excluded)
    ttl_s: int = 3600                   # results kept this long after the job ends
    idempotency_ttl_s: int = 600
    cache_ttl_s: int = 3600
    api_workers: int = 2
    local_workers: int = 1
    max_text_codepoints: int = 1000
    model_cooldown_s: int = 60          # pause after a provider 429; doubles on each further 429 ...
    model_cooldown_max_s: int = 3600    # ... up to this, and resets after a successful job


@dataclass
class ModelState:
    """Public availability of one model right now (contract 2.3)."""
    status: str                          # available | rate_limited | unavailable
    reason: Optional[str] = None
    retry_after_s: Optional[int] = None
    requests_per_day: Optional[int] = None
    remaining_today_estimate: Optional[int] = None
    resets_at: Optional[float] = None    # epoch seconds; when quota / pause ends

    @property
    def ready(self) -> bool:
        return self.status == "available"


NOT_HOSTED_REASON = ("Not hosted on this server (too slow on its CPU). "
                     "See its benchmark results instead.")
LOCAL_DOWN_REASON = "The local model server (Ollama) is not reachable yet."
LOCAL_MISSING_REASON = "This local model is not downloaded on this server yet."
PROBE_TTL_OK_S, PROBE_TTL_FAIL_S, PROBE_TIMEOUT_S = 15, 5, 2


def probe_ollama(base_url: str) -> Optional[set]:
    """Model ids served by an OpenAI-compatible endpoint (Ollama: GET /v1/models), or None if the
    server does not answer. Uses urllib (not requests): the URL comes from our own config."""
    import json
    import urllib.request
    try:
        with urllib.request.urlopen(base_url.rstrip("/") + "/models", timeout=PROBE_TIMEOUT_S) as r:
            data = json.load(r)
        return {str(m.get("id")) for m in data.get("data", []) if isinstance(m, dict)}
    except Exception:  # noqa: BLE001 - any failure means "not reachable"
        return None


def _has_model(served: set, model: str) -> bool:
    return model in served or f"{model}:latest" in served or (model.endswith(":latest") and model[:-7] in served)


QUOTA_REASON = "Daily free quota of this model is used up (backend estimate). It resets at 00:00 UTC."
PROVIDER_429_REASON = "The provider is rate limiting this model. Try again later or choose another model."


@dataclass(eq=False)
class Job:
    id: str
    client_id: str
    model_id: str
    lane: str
    created_at: float
    status: str = "pending"             # pending | running | completed | partial | error
    updated_at: float = 0.0
    finished_at: Optional[float] = None
    text: Optional[str] = field(default=None, repr=False)   # cleared as soon as a worker takes the job
    cache_key: Optional[str] = field(default=None, repr=False)
    rec: Optional[Recorder] = field(default=None, repr=False)
    cancel: threading.Event = field(default_factory=threading.Event, repr=False)
    result: Optional[AnalysisResult] = field(default=None, repr=False)
    error_code: Optional[str] = None
    from_cache: bool = False


def _utc_day(ts: float) -> str:
    return datetime.fromtimestamp(ts, timezone.utc).strftime("%Y-%m-%d")


def _seconds_to_utc_midnight(ts: float) -> int:
    now = datetime.fromtimestamp(ts, timezone.utc)
    nxt = (now + timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
    return max(1, math.ceil((nxt - now).total_seconds()))   # ceil: resets_at lands on 00:00:00


def classify_failure(result: AnalysisResult) -> str:
    """Contract error code for a run without a decision. Never guesses a label."""
    errs = result.metadata.llm_errors
    if any(e in ("RateLimitError", "QuotaExceeded") for e in errs):
        return "LLM_QUOTA_EXCEEDED"
    if any(s.status == "skipped" and "deadline" in s.summary for s in result.steps):
        return "DEADLINE_EXCEEDED"
    if errs:
        return "LLM_PROVIDER_ERROR"
    if result.error and result.error.startswith("pipeline aborted"):
        return "INTERNAL"
    return "LLM_INVALID_OUTPUT"


class JobManager:
    def __init__(self, cfg: Settings, registry: Registry, limits: Optional[Limits] = None,
                 run_fn: Callable = run_analysis, clock: Callable[[], float] = time.time,
                 env=None, start_workers: bool = True, local_probe: Optional[Callable] = None):
        self.cfg, self.registry, self.limits = cfg, registry, limits or Limits()
        self.run_fn, self.clock = run_fn, clock
        self.env = env
        self._lock = threading.RLock()
        self._wake = threading.Condition(self._lock)
        self._jobs: Dict[str, Job] = {}
        self._queues: Dict[str, Deque[Job]] = {"local": deque(), "api": deque()}
        self._client_hits: Dict[str, Deque[float]] = {}
        self._idem: Dict[Tuple[str, str], Tuple[str, float]] = {}
        self._cache: Dict[str, Tuple[AnalysisResult, float]] = {}
        self._day, self._day_count = _utc_day(clock()), 0
        self._model_used: Dict[str, int] = {}               # LLM requests sent today, per model
        self._paused: Dict[str, float] = {}                 # model -> paused until (provider 429)
        self._strikes: Dict[str, int] = {}                  # consecutive provider 429s
        self._local_probe = local_probe                     # None: probe_ollama (looked up at call time)
        self._probe_lock = threading.Lock()
        self._probe_cache: Dict[str, Tuple[float, Optional[set]]] = {}   # base_url -> (checked_at, ids)
        self._stop = False
        self._threads: List[threading.Thread] = []
        if start_workers:
            for lane, n in (("local", self.limits.local_workers), ("api", self.limits.api_workers)):
                for i in range(n):
                    t = threading.Thread(target=self._worker, args=(lane,), name=f"job-{lane}-{i}", daemon=True)
                    t.start()
                    self._threads.append(t)

    # ------------------------------------------------------------------ public API
    def submit(self, text: str, model_id: Optional[str], client_id: str,
               idempotency_key: Optional[str] = None) -> Job:
        if not isinstance(client_id, str) or not CLIENT_ID_RE.match(client_id):
            raise JobError(422, "INVALID_INPUT", "Missing or invalid X-Client-Id")
        if idempotency_key is not None and not IDEM_KEY_RE.match(idempotency_key):
            raise JobError(422, "INVALID_INPUT", "Invalid Idempotency-Key")
        if not isinstance(text, str):
            raise JobError(422, "INVALID_INPUT", "text must be a string")
        text = text.strip()
        if not 1 <= len(text) <= self.limits.max_text_codepoints:
            raise JobError(422, "INVALID_INPUT",
                           f"text must be 1..{self.limits.max_text_codepoints} characters")
        model_id = model_id or self.registry.default_model
        spec = self.registry.get(model_id)
        if spec is None or not spec.enabled:
            raise JobError(422, "UNKNOWN_MODEL", "Unknown model")
        self._refresh_local(spec)
        now = self.clock()
        with self._lock:
            state = self._model_state(spec, now)
            if not state.ready:
                raise JobError(409, "MODEL_NOT_READY", "Model is not available",
                               retry_after_s=state.retry_after_s, reason=state.reason)
            self._sweep(now)
            if idempotency_key is not None:
                hit = self._idem.get((client_id, idempotency_key))
                if hit and hit[0] in self._jobs:
                    return self._jobs[hit[0]]
            self._check_client_rate(client_id, now)
            cache_key = self._cache_key(text, model_id)
            cached = self._cache.get(cache_key)
            if cached is None:
                self._check_daily(now)
                if sum(len(q) for q in self._queues.values()) >= self.limits.max_queue:
                    raise JobError(503, "QUEUE_FULL", "Too many analyses waiting", retry_after_s=30)
            job = Job(id="an_" + secrets.token_urlsafe(16), client_id=client_id, model_id=model_id,
                      lane=spec.kind, created_at=now, updated_at=now, cache_key=cache_key)
            self._jobs[job.id] = job
            self._client_hits.setdefault(client_id, deque()).append(now)
            if idempotency_key is not None:
                self._idem[(client_id, idempotency_key)] = (job.id, now)
            if cached is not None:
                result = cached[0].model_copy(deep=True)
                result.metadata.params = {**result.metadata.params, "cached": True}
                job.result, job.from_cache = result, True
                self._finish(job, self._status_of(result), now)
                return job
            self._day_count += 1
            job.text = text
            self._queues[job.lane].append(job)
            self._wake.notify_all()
            return job

    def get(self, job_id: str, client_id: str) -> Job:
        with self._lock:
            self._sweep(self.clock())
            job = self._jobs.get(job_id) if isinstance(job_id, str) else None
            if job is None or not isinstance(client_id, str) or \
                    not hmac.compare_digest(job.client_id.encode(), client_id.encode()):
                raise not_found()        # a different client gets exactly the same answer as a wrong id
            return job

    def cancel(self, job_id: str, client_id: str) -> str:
        """Returns the status at the time of the request (contract 2.6)."""
        with self._lock:
            job = self.get(job_id, client_id)
            before = job.status
            if job.status == "pending":
                try:
                    self._queues[job.lane].remove(job)
                except ValueError:
                    pass
                job.text = None
                job.error_code = "CANCELLED"
                self._finish(job, "error", self.clock())
            elif job.status == "running":
                job.cancel.set()     # the pipeline stops at its next step boundary
            return before

    def queue_position(self, job: Job) -> Optional[int]:
        with self._lock:
            if job.status != "pending":
                return None
            try:
                return self._queues[job.lane].index(job) + 1
            except ValueError:
                return None

    def expires_at(self, job: Job) -> float:
        return (job.finished_at or job.created_at) + self.limits.ttl_s

    def daily_remaining(self) -> Tuple[int, int]:
        """(remaining jobs today, seconds until the UTC reset)."""
        now = self.clock()
        with self._lock:
            self._roll_day(now)
            return max(0, self.limits.global_daily - self._day_count), _seconds_to_utc_midnight(now)

    def model_state(self, spec: ModelSpec) -> ModelState:
        self._refresh_local(spec)
        with self._lock:
            return self._model_state(spec, self.clock())

    def any_model_ready(self) -> bool:
        return any(self.model_state(m).ready for m in self.registry.enabled())

    def stop(self):
        with self._lock:
            self._stop = True
            self._wake.notify_all()
        for t in self._threads:
            t.join(timeout=5)

    # ------------------------------------------------------------------ worker
    def _worker(self, lane: str):
        while True:
            with self._lock:
                while not self._stop and not self._queues[lane]:
                    self._wake.wait(timeout=1.0)
                if self._stop:
                    return
                job = self._queues[lane].popleft()
                text, job.text = job.text, None
                spec = self.registry.get(job.model_id)
                now = self.clock()
                if self._model_state(spec, now).status == "rate_limited":
                    # Paused after this job was queued: do not spend another request on it.
                    job.error_code = "LLM_QUOTA_EXCEEDED"
                    self._finish(job, "error", now)
                    continue
                job.rec = Recorder(float(spec.deadline_s), cancel_event=job.cancel)
                job.status, job.updated_at = "running", now
            self._execute(job, spec, text)
            del text

    def _execute(self, job: Job, spec: ModelSpec, text: str):
        try:
            cfg = settings_for_model(self.cfg, spec, self._env())
            result, _shots = self.run_fn(text, cfg, rec=job.rec)   # screenshots are dropped here
        except Exception as e:  # noqa: BLE001 - never log the SMS or the exception text
            log.error("job %s crashed: %s", job.id, type(e).__name__)
            with self._lock:
                job.error_code = "INTERNAL"
                self._finish(job, "error", self.clock())
            return
        with self._lock:
            now = self.clock()
            job.result = result
            status = self._status_of(result)
            self._count_requests(spec, result, now)
            if status == "error":
                job.error_code = "CANCELLED" if job.cancel.is_set() else classify_failure(result)
            elif job.cache_key:
                self._cache[job.cache_key] = (result, now)
            if job.error_code == "LLM_QUOTA_EXCEEDED" or "RateLimitError" in result.metadata.llm_errors:
                self._pause(spec, now)
            elif status != "error":
                self._strikes.pop(spec.id, None)
            self._finish(job, status, now)

    # ------------------------------------------------------------------ helpers
    @staticmethod
    def _status_of(result: AnalysisResult) -> str:
        if result.verdict.label is None:
            return "error"
        return "completed" if result.status == "ok" else "partial"

    def _finish(self, job: Job, status: str, now: float):
        job.status, job.updated_at, job.finished_at = status, now, now

    def _env(self):
        import os
        return self.env if self.env is not None else os.environ

    def _cache_key(self, text: str, model_id: str) -> str:
        return hashlib.sha256(f"{PIPELINE_VERSION}\0{model_id}\0{text}".encode()).hexdigest()

    def _check_client_rate(self, client_id: str, now: float):
        hits = self._client_hits.get(client_id)
        if not hits:
            return
        while hits and now - hits[0] >= self.limits.per_client_window_s:
            hits.popleft()
        if len(hits) >= self.limits.per_client:
            retry = int(self.limits.per_client_window_s - (now - hits[0])) + 1
            raise JobError(429, "RATE_LIMITED", "Too many analyses from this client", retry_after_s=retry)

    def _roll_day(self, now: float):
        day = _utc_day(now)
        if day != self._day:
            self._day, self._day_count = day, 0
            self._model_used.clear()

    def _model_state(self, spec: ModelSpec, now: float) -> ModelState:
        reason = spec.unavailable_reason(self._env())
        if reason:
            return ModelState("unavailable", reason)
        if spec.kind == "local":
            if not self._hosts_local(spec):
                return ModelState("unavailable", NOT_HOSTED_REASON)
            served = self._probe_cache.get(spec.resolved_base_url(self._env()), (0.0, None))[1]
            if served is None:
                return ModelState("unavailable", LOCAL_DOWN_REASON)
            if not _has_model(served, spec.model):
                return ModelState("unavailable", LOCAL_MISSING_REASON)
            return ModelState("available")
        self._roll_day(now)
        rpd = spec.requests_per_day
        used = self._model_used.get(spec.id, 0)
        remaining = max(0, rpd - used) if rpd else None
        midnight = now + _seconds_to_utc_midnight(now)
        if rpd and remaining == 0:
            return ModelState("rate_limited", QUOTA_REASON, _seconds_to_utc_midnight(now), rpd, 0, midnight)
        until = self._paused.get(spec.id)
        if until is not None and until > now:
            return ModelState("rate_limited", PROVIDER_429_REASON, max(1, int(until - now + 0.999)), rpd,
                              remaining, until)
        return ModelState("available", None, None, rpd, remaining, midnight if rpd else None)

    def _refresh_local(self, spec: ModelSpec):
        """Ask the local model server which models it has; cached, and never under the main lock."""
        if spec.kind != "local" or spec.unavailable_reason(self._env()) or not self._hosts_local(spec):
            return
        url = spec.resolved_base_url(self._env())
        with self._probe_lock:
            checked, served = self._probe_cache.get(url, (None, None))
            ttl = PROBE_TTL_OK_S if served is not None else PROBE_TTL_FAIL_S
            if checked is not None and time.monotonic() - checked < ttl:
                return
            probe = self._local_probe or probe_ollama
            self._probe_cache[url] = (time.monotonic(), probe(url))

    def _hosts_local(self, spec: ModelSpec) -> bool:
        """LOCAL_MODELS_HOSTED: unset = every local model (Oracle VM with compose); "none" = no
        local model (API-only host); otherwise a comma list of model ids."""
        raw = self._env().get("LOCAL_MODELS_HOSTED")
        if raw is None:
            return True
        ids = {x.strip() for x in raw.split(",") if x.strip()}
        return spec.id in ids and "none" not in ids

    def _count_requests(self, spec: ModelSpec, result: AnalysisResult, now: float):
        if spec.kind == "local":
            return
        self._roll_day(now)
        self._model_used[spec.id] = self._model_used.get(spec.id, 0) + max(0, result.metadata.llm_calls)

    def _pause(self, spec: ModelSpec, now: float):
        if spec.kind == "local":
            return
        n = self._strikes.get(spec.id, 0)
        self._strikes[spec.id] = n + 1
        pause = min(self.limits.model_cooldown_s * (2 ** n), self.limits.model_cooldown_max_s)
        self._paused[spec.id] = now + pause
        log.warning("model %s rate limited by provider; paused %ss", spec.id, pause)

    def _check_daily(self, now: float):
        self._roll_day(now)
        if self._day_count >= self.limits.global_daily:
            raise JobError(429, "DAILY_LIMIT_REACHED", "Daily analysis limit reached",
                           retry_after_s=_seconds_to_utc_midnight(now),
                           reason="The free daily quota of the service is used up. It resets at 00:00 UTC.")

    def _sweep(self, now: float):
        L = self.limits
        for jid in [j.id for j in self._jobs.values() if j.finished_at and now - j.finished_at >= L.ttl_s]:
            del self._jobs[jid]
        for k in [k for k, (_, t) in self._idem.items() if now - t >= L.idempotency_ttl_s]:
            del self._idem[k]
        for k in [k for k, (_, t) in self._cache.items() if now - t >= L.cache_ttl_s]:
            del self._cache[k]
        for c in [c for c, h in self._client_hits.items() if not h or now - h[-1] >= L.per_client_window_s]:
            del self._client_hits[c]
