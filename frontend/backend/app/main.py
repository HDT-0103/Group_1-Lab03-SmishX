import asyncio
import re
import secrets
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.analysis import AnalysisService
from app.config import Settings
from app.contracts import (
    AnalysisRequest,
    AnalysisResult,
    AsyncAnalysis,
    AsyncAnalysisCancelled,
    AsyncAnalysisCreated,
    AsyncAnalysisRequest,
    CompareResponse,
    EnginesResponse,
    ErrorCode,
    ErrorResponse,
    HealthResponse,
    MessageRequest,
    ResearchOverview,
    ResearchProjectsResponse,
)
from app.engines import EngineRegistry, SmishXAgentAdapter, ViGuardMLAdapter
from app.errors import ServiceError
from app.frontend import mount_frontend
from app.research import PROJECTS, load_overview, load_report
from app.research_contracts import ResearchReport
from app.smishx_backend import SmishXBackendEngine
from app.smishx_worker import SmishXWorkerEngine

SESSION_COOKIE = "sx_sid"
SESSION_ID = re.compile(r"^[A-Za-z0-9_-]{32,64}$")


class BodyLimitMiddleware:
    """Bound buffered request bytes, including bodies without Content-Length."""

    def __init__(self, app: ASGIApp, limit: int):
        self.app, self.limit = app, limit

    async def __call__(self, scope: Scope, receive: Receive, send: Send):
        if scope["type"] != "http" or scope["method"] not in {"POST", "PUT", "PATCH"}:
            await self.app(scope, receive, send)
            return
        chunks: list[Message] = []
        size = 0
        while True:
            message = await receive()
            if message["type"] == "http.disconnect":
                return
            size += len(message.get("body", b""))
            if size > self.limit:
                error = ServiceError(ErrorCode.REQUEST_TOO_LARGE, 413)
                response = JSONResponse(error.response.model_dump(mode="json"), 413)
                await response(scope, receive, send)
                return
            chunks.append(message)
            if not message.get("more_body", False):
                break
        iterator = iter(chunks)

        async def replay() -> Message:
            buffered = next(iterator, None)
            return buffered if buffered is not None else await receive()

        await self.app(scope, replay, send)


def create_app(settings: Settings | None = None, registry: EngineRegistry | None = None) -> FastAPI:
    config = settings if settings is not None else Settings.from_env()
    engines = (
        registry
        if registry is not None
        else EngineRegistry(
            [
                ViGuardMLAdapter(),
                # Explicit operator opt-in only: without a backend URL, worker URL or a
                # recorded-runs path the engine stays not-ready, exactly as before. The async
                # backend (contract v1) takes precedence over the legacy synchronous worker.
                SmishXBackendEngine(config)
                if config.smishx_backend_url
                else SmishXWorkerEngine(config)
                if config.smishx_worker_url or config.smishx_recorded_runs_path
                else SmishXAgentAdapter(),
            ]
        )
    )
    service = AnalysisService(engines, config)

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        yield
        for engine in engines.all():
            close = getattr(engine, "aclose", None)
            if close is not None:
                await close()

    app = FastAPI(
        lifespan=lifespan,
        title="ViGuard Intelligence API",
        version="1.0.0",
        docs_url=None if config.production else "/docs",
        redoc_url=None if config.production else "/redoc",
        openapi_url=None if config.production else "/openapi.json",
    )
    app.add_middleware(BodyLimitMiddleware, limit=config.max_body_bytes)
    if config.allowed_origins:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=list(config.allowed_origins),
            allow_methods=["GET", "POST", "DELETE"],
            allow_headers=["Content-Type"],
        )

    @app.exception_handler(ServiceError)
    async def service_error(_request: Request, error: ServiceError):
        body = error.response.model_dump(mode="json")
        retry = body["error"].get("retry_after_s")
        if retry is None:
            body["error"].pop("retry_after_s")  # absent unless the upstream gave a wait time
        if retry is not None:
            headers = {"Retry-After": str(retry)}
        else:
            headers = {"Retry-After": "1"} if error.status == 429 else None
        return JSONResponse(body, error.status, headers=headers)

    @app.exception_handler(RequestValidationError)
    async def validation_error(request: Request, _error: RequestValidationError):
        return await service_error(request, ServiceError(ErrorCode.INVALID_REQUEST, 422))

    @app.exception_handler(HTTPException)
    async def http_error(request: Request, error: HTTPException):
        code = ErrorCode.NOT_FOUND if error.status_code == 404 else ErrorCode.INVALID_REQUEST
        return await service_error(request, ServiceError(code, error.status_code))

    @app.exception_handler(Exception)
    async def internal_error(request: Request, _error: Exception):
        return await service_error(request, ServiceError(ErrorCode.INTERNAL_ERROR, 500))

    @app.middleware("http")
    async def privacy_headers(request: Request, call_next: Callable[[Request], Awaitable]):
        try:
            response = await call_next(request)
        except Exception:
            # Handle before ServerErrorMiddleware can re-raise into ASGI logs.
            response = await service_error(request, ServiceError(ErrorCode.INTERNAL_ERROR, 500))
        response.headers["Cache-Control"] = "no-store"
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
        if config.production:
            response.headers["Strict-Transport-Security"] = "max-age=31536000"
            response.headers["Content-Security-Policy"] = (
                "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
                "img-src 'self' data:; font-src 'self' data:; connect-src 'self'; "
                "object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
            )
        return response

    errors = {
        code: {"model": ErrorResponse} for code in (404, 409, 413, 422, 429, 500, 502, 503, 504)
    }

    @app.get("/api/v1/health", response_model=HealthResponse)
    async def health():
        return HealthResponse()

    @app.get("/api/v1/engines", response_model=EnginesResponse)
    async def list_engines():
        # Async engines refresh their (briefly cached) discovery here; others answer from memory.
        await asyncio.gather(
            *(engine.refresh() for engine in engines.all() if hasattr(engine, "refresh"))
        )
        return EnginesResponse(engines=engines.list_info())

    @app.post("/api/v1/analyze", response_model=AnalysisResult, responses=errors)
    async def analyze(request: AnalysisRequest):
        message = MessageRequest(text=request.text, options=request.options)
        return await service.analyze_message(request.engine_id, message)

    @app.post(
        "/api/v1/compare",
        response_model=CompareResponse,
        responses={
            **errors,
            503: {"model": CompareResponse},
        },
    )
    async def compare(request: MessageRequest):
        result, status = await service.compare_engines(request)
        return JSONResponse(result.model_dump(mode="json"), status)

    def async_engine(engine_id: str) -> SmishXBackendEngine:
        engine = engines.get(engine_id)
        if not isinstance(engine, SmishXBackendEngine):
            raise ServiceError(
                ErrorCode.INVALID_REQUEST,
                422,
                engine_id,
                "This engine does not support asynchronous analyses.",
            )
        return engine

    def client_ip(request: Request) -> str:
        """Peer address, or the entry added by the Nth trusted proxy. Used only to derive the
        HMAC client id; never stored or logged."""
        hops = config.trusted_proxy_hops
        if hops:
            chain = [
                part.strip()
                for part in request.headers.get("x-forwarded-for", "").split(",")
                if part.strip()
            ]
            if len(chain) >= hops:
                return chain[-hops]
        return request.client.host if request.client else "unknown"

    def identity_of(request: Request) -> str:
        """Session cookie first; the (proxy-aware) IP only when the browser sends none."""
        sid = request.cookies.get(SESSION_COOKIE)
        if sid and SESSION_ID.fullmatch(sid):
            return f"sid:{sid}"
        return f"ip:{client_ip(request)}"

    @app.post(
        "/api/v1/analyses",
        response_model=AsyncAnalysisCreated,
        status_code=202,
        responses=errors,
    )
    async def create_analysis(request: AsyncAnalysisRequest, http: Request, response: Response):
        engine = async_engine(request.engine_id)
        identity = identity_of(http)
        if identity.startswith("ip:"):
            # First job of this browser: issue a random session id. It is the primary identity from
            # now on, so shared or changing IPs neither merge users nor break polling.
            sid = secrets.token_urlsafe(32)
            identity = f"sid:{sid}"
            response.set_cookie(
                SESSION_COOKIE,
                sid,
                max_age=86400,
                httponly=True,
                samesite="strict",
                secure=config.production,
                path="/api/v1",
            )
        return await engine.create(request.text, request.model, identity)

    @app.get("/api/v1/analyses/{analysis_id}", response_model=AsyncAnalysis, responses=errors)
    async def get_analysis(analysis_id: str, http: Request, engine_id: str = "smishx-agent"):
        return await async_engine(engine_id).get(analysis_id, identity_of(http))

    @app.delete(
        "/api/v1/analyses/{analysis_id}",
        response_model=AsyncAnalysisCancelled,
        status_code=202,
        responses=errors,
    )
    async def cancel_analysis(analysis_id: str, http: Request, engine_id: str = "smishx-agent"):
        return await async_engine(engine_id).cancel(analysis_id, identity_of(http))

    @app.get("/api/v1/research/projects", response_model=ResearchProjectsResponse)
    async def research_projects():
        return ResearchProjectsResponse(projects=PROJECTS)

    @app.get(
        "/api/v1/research/{project_id}/overview",
        response_model=ResearchOverview,
        responses=errors,
    )
    async def research_overview(project_id: str):
        return load_overview(config.research_artifact_path, project_id)

    @app.get(
        "/api/v1/research/{project_id}/report", response_model=ResearchReport, responses=errors
    )
    async def research_report(project_id: str):
        return load_report(config.research_artifact_path, project_id)

    if config.frontend_dist_path is not None:
        mount_frontend(app, config.frontend_dist_path)
    return app


app = create_app()
