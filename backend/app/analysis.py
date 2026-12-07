import asyncio

from app.config import Settings
from app.contracts import (
    AnalysisResult,
    CompareResponse,
    EngineFailure,
    EngineSuccess,
    ErrorCode,
    MessageRequest,
)
from app.engines import EngineRegistry
from app.errors import ServiceError

ENGINE_IDS = ("viguard-ml", "smishx-agent")


class AnalysisService:
    def __init__(self, registry: EngineRegistry, settings: Settings):
        self.registry = registry
        self.settings = settings
        # Accessed on the ASGI event loop only. No waiting queue or auto retry.
        self._active = 0

    async def analyze_message(self, engine_id: str, request: MessageRequest) -> AnalysisResult:
        engine = self.registry.get(engine_id)
        if not engine.is_ready():
            raise ServiceError(ErrorCode.MODEL_NOT_READY, 503, engine_id)
        if self._active >= self.settings.max_concurrent_analyses:
            raise ServiceError(ErrorCode.RATE_LIMITED, 429, engine_id)
        self._active += 1
        try:
            timeout = (
                getattr(engine, "timeout_seconds", None) or self.settings.engine_timeout_seconds
            )
            async with asyncio.timeout(timeout):
                result = await engine.analyze(request)
            if result.engine_id != engine_id:
                raise ValueError("Engine identity mismatch.")
            return result
        except ServiceError:
            raise
        except TimeoutError:
            raise ServiceError(ErrorCode.UPSTREAM_TIMEOUT, 504, engine_id) from None
        except Exception:
            # Never serialize or log provider exception messages (may contain SMS/secrets).
            raise ServiceError(ErrorCode.UPSTREAM_FAILURE, 502, engine_id) from None
        finally:
            self._active -= 1

    async def compare_engines(self, request: MessageRequest) -> tuple[CompareResponse, int]:
        async def run(engine_id: str) -> EngineSuccess | EngineFailure:
            try:
                result = await self.analyze_message(engine_id, request)
                return EngineSuccess(engine_id=engine_id, status=result.status, result=result)
            except ServiceError as error:
                return EngineFailure(engine_id=engine_id, error=error.response.error)

        # gather preserves engine order; cancellation propagates to unfinished work.
        outcomes = await asyncio.gather(*(run(engine_id) for engine_id in ENGINE_IDS))
        successes = [outcome for outcome in outcomes if isinstance(outcome, EngineSuccess)]
        if not successes:
            return CompareResponse(status="error", engines=outcomes), 503
        completed = len(successes) == 2 and all(item.status == "completed" for item in successes)
        response = CompareResponse(status="completed" if completed else "partial", engines=outcomes)
        return response, 200
