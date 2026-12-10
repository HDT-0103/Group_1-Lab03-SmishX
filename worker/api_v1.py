"""HTTP API v1 (B5). Contract: docs/api-contract.md.

All responses are JSON with "schema_version". Every non-2xx body is the common error body
({"schema_version", "error": {code, message, retry_after_s, reason}}); 429 and 503 also carry a
Retry-After header. The SMS text is never logged.
"""
import functools
import hmac
import json
import logging
import os
from typing import Mapping, Optional

from fastapi import APIRouter, FastAPI, Request
from fastapi.responses import JSONResponse

from .jobs import JobError, JobManager, Limits
from .views import accepted_view, analysis_view, engine_view, error_body, models_view, CancelAccepted

log = logging.getLogger("smishx.api")
MAX_BODY_BYTES = 8192
REQUEST_ID_MAX = 128
ALLOWED_FIELDS = {"text", "model"}

_LIMIT_ENV = {
    "max_queue": "MAX_QUEUE", "per_client": "PER_CLIENT_JOBS", "per_client_window_s": "PER_CLIENT_WINDOW_S",
    "global_daily": "GLOBAL_DAILY_JOBS", "ttl_s": "RESULT_TTL_S", "idempotency_ttl_s": "IDEMPOTENCY_TTL_S",
    "cache_ttl_s": "CACHE_TTL_S", "api_workers": "API_WORKERS", "local_workers": "LOCAL_WORKERS",
    "model_cooldown_s": "MODEL_COOLDOWN_S", "model_cooldown_max_s": "MODEL_COOLDOWN_MAX_S",
}


def limits_from_env(env: Optional[Mapping[str, str]] = None) -> Limits:
    env = os.environ if env is None else env
    kw = {}
    for field, name in _LIMIT_ENV.items():
        raw = env.get(name)
        if raw in (None, ""):
            continue
        try:
            value = int(raw)
        except ValueError:
            raise ValueError(f"{name} must be an integer") from None
        if value < 1:
            raise ValueError(f"{name} must be >= 1")
        kw[field] = value
    return Limits(**kw)


def _headers(request: Request, extra: Optional[dict] = None) -> dict:
    h = {"Cache-Control": "no-store"}
    rid = request.headers.get("x-request-id")
    if rid and len(rid) <= REQUEST_ID_MAX and rid.isprintable():
        h["X-Request-ID"] = rid
    if extra:
        h.update(extra)
    return h


def error_response(request: Request, e: JobError) -> JSONResponse:
    extra = {}
    if e.status in (429, 503) and e.retry_after_s is None:
        e.retry_after_s = 30
    if e.retry_after_s is not None:
        extra["Retry-After"] = str(int(e.retry_after_s))
    return JSONResponse(error_body(e).model_dump(), status_code=e.status, headers=_headers(request, extra))


def ok(request: Request, model, status: int = 200, extra: Optional[dict] = None) -> JSONResponse:
    return JSONResponse(model.model_dump(), status_code=status, headers=_headers(request, extra))


def install_v1(app: FastAPI, token: str, mgr: Optional[JobManager], not_ready_reason: Optional[str] = None):
    """Mount /v1. `mgr` is None when the engine could not start (e.g. bad models.yaml): every
    authenticated endpoint then answers 503 ENGINE_NOT_READY, /v1/health still answers ok."""
    r = APIRouter(prefix="/v1")

    def check_auth(request: Request) -> None:
        auth = request.headers.get("authorization") or ""
        given = auth[7:] if auth.lower().startswith("bearer ") else ""
        if not token or not hmac.compare_digest(given.encode(), token.encode()):
            raise JobError(401, "UNAUTHORIZED", "Missing or invalid token")

    def engine_or_503() -> JobManager:
        if mgr is None:
            raise JobError(503, "ENGINE_NOT_READY", "Engine is not ready", retry_after_s=60,
                           reason=not_ready_reason or "engine failed to start")
        return mgr

    def guarded(fn):
        @functools.wraps(fn)      # FastAPI reads fn's signature (request, path params)
        async def handler(request: Request, **kw):
            try:
                check_auth(request)
                return await fn(request, **kw)
            except JobError as e:
                return error_response(request, e)
            except Exception as e:  # noqa: BLE001
                log.error("v1 handler crashed: %s", type(e).__name__)   # never the SMS or exception text
                return error_response(request, JobError(500, "INTERNAL", "Internal error"))
        return handler

    @r.get("/health")
    async def health():
        return JSONResponse({"status": "ok"}, headers={"Cache-Control": "no-store"})

    async def engine(request: Request):
        return ok(request, engine_view(engine_or_503()))

    async def models(request: Request):
        m = engine_or_503()
        return ok(request, models_view(m))

    async def create(request: Request):
        m = engine_or_503()
        raw = await request.body()
        if len(raw) > MAX_BODY_BYTES:
            raise JobError(413, "PAYLOAD_TOO_LARGE", "Request body too large")
        try:
            body = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, ValueError):
            raise JobError(422, "INVALID_INPUT", "Body must be a JSON object") from None
        if not isinstance(body, dict):
            raise JobError(422, "INVALID_INPUT", "Body must be a JSON object")
        unknown = sorted(set(body) - ALLOWED_FIELDS)
        if unknown:
            raise JobError(422, "INVALID_INPUT", "Unknown field(s): " + ", ".join(unknown[:5])[:200])
        model = body.get("model")
        if model is not None and not isinstance(model, str):
            raise JobError(422, "INVALID_INPUT", "model must be a string")
        eng = engine_view(m)
        if not eng.ready:
            waits = [s.retry_after_s for s in map(m.model_state, m.registry.enabled()) if s.retry_after_s]
            raise JobError(503, "ENGINE_NOT_READY", "Engine is not ready",
                           retry_after_s=min(waits) if waits else 60, reason=eng.reason)
        job = m.submit(body.get("text"), model or None, request.headers.get("x-client-id"),
                       idempotency_key=request.headers.get("idempotency-key"))
        return ok(request, accepted_view(job, m), 202, {"Location": f"/v1/analyses/{job.id}"})

    async def get_one(request: Request, analysis_id: str):
        m = engine_or_503()
        job = m.get(analysis_id, request.headers.get("x-client-id") or "")
        return ok(request, analysis_view(job, m))

    async def cancel(request: Request, analysis_id: str):
        m = engine_or_503()
        status = m.cancel(analysis_id, request.headers.get("x-client-id") or "")
        return ok(request, CancelAccepted(analysis_id=analysis_id, status=status), 202)

    r.add_api_route("/engine", guarded(engine), methods=["GET"])
    r.add_api_route("/models", guarded(models), methods=["GET"])
    r.add_api_route("/analyses", guarded(create), methods=["POST"], status_code=202)
    r.add_api_route("/analyses/{analysis_id}", guarded(get_one), methods=["GET"])
    r.add_api_route("/analyses/{analysis_id}", guarded(cancel), methods=["DELETE"], status_code=202)
    app.include_router(r)

    # Unknown /v1 paths and wrong methods: common error body instead of FastAPI's {"detail": ...}.
    from starlette.exceptions import HTTPException as StarletteHTTPException

    @app.exception_handler(StarletteHTTPException)
    async def http_error(request: Request, exc: StarletteHTTPException):
        if request.url.path.startswith("/v1"):
            code = {404: "NOT_FOUND", 405: "NOT_FOUND", 413: "PAYLOAD_TOO_LARGE"}.get(exc.status_code, "INVALID_INPUT")
            status = 404 if exc.status_code == 405 else exc.status_code
            msg = {"NOT_FOUND": "Not found", "PAYLOAD_TOO_LARGE": "Request body too large"}.get(code, "Invalid request")
            return error_response(request, JobError(status, code, msg))
        return JSONResponse({"detail": exc.detail}, status_code=exc.status_code, headers=getattr(exc, "headers", None))
