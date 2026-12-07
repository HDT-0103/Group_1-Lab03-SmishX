from collections.abc import Awaitable, Callable

from fastapi import FastAPI, Request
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
from app.smishx_worker import SmishXWorkerEngine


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
                # Explicit operator opt-in only: without a worker URL or a recorded-runs path the
                # engine stays not-ready, exactly as before.
                SmishXWorkerEngine(config)
                if config.smishx_worker_url or config.smishx_recorded_runs_path
                else SmishXAgentAdapter(),
            ]
        )
    )
    service = AnalysisService(engines, config)
    app = FastAPI(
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
            allow_methods=["GET", "POST"],
            allow_headers=["Content-Type"],
        )

    @app.exception_handler(ServiceError)
    async def service_error(_request: Request, error: ServiceError):
        headers = {"Retry-After": "1"} if error.status == 429 else None
        return JSONResponse(error.response.model_dump(mode="json"), error.status, headers=headers)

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

    errors = {code: {"model": ErrorResponse} for code in (404, 413, 422, 429, 500, 502, 503, 504)}

    @app.get("/api/v1/health", response_model=HealthResponse)
    async def health():
        return HealthResponse()

    @app.get("/api/v1/engines", response_model=EnginesResponse)
    async def list_engines():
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
