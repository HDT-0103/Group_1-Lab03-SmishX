from typing import Protocol

from app.contracts import AnalysisResult, EngineInfo, ErrorCode, MessageRequest
from app.errors import ServiceError


class AnalysisEngine(Protocol):
    def get_info(self) -> EngineInfo: ...

    def is_ready(self) -> bool: ...

    async def analyze(self, request: MessageRequest) -> AnalysisResult: ...


class ViGuardMLAdapter:
    def get_info(self) -> EngineInfo:
        return EngineInfo(
            engine_id="viguard-ml",
            name="ViGuard ML",
            version=None,
            ready=False,
            mode="not_ready",
            reason="Validated pipeline, label mapping and artifact handoff are pending.",
            capabilities=["classification"],
            taxonomy_version=None,
            labels=["Safe", "Advertisement", "Scam"],
        )

    def is_ready(self) -> bool:
        return False

    async def analyze(self, request: MessageRequest) -> AnalysisResult:
        raise ServiceError(ErrorCode.MODEL_NOT_READY, 503, "viguard-ml")


class SmishXAgentAdapter:
    def get_info(self) -> EngineInfo:
        return EngineInfo(
            engine_id="smishx-agent",
            name="SmishX Agent",
            version=None,
            ready=False,
            mode="not_ready",
            reason="Agent interface, provider configuration and taxonomy handoff are pending.",
            capabilities=["agent_analysis"],
            taxonomy_version=None,
            labels=[],
        )

    def is_ready(self) -> bool:
        return False

    async def analyze(self, request: MessageRequest) -> AnalysisResult:
        raise ServiceError(ErrorCode.MODEL_NOT_READY, 503, "smishx-agent")


class EngineRegistry:
    def __init__(self, engines: list[AnalysisEngine]):
        self._engines: dict[str, AnalysisEngine] = {}
        for engine in engines:
            engine_id = engine.get_info().engine_id
            if engine_id in self._engines:
                raise ValueError("Duplicate engine ID.")
            self._engines[engine_id] = engine

    def all(self) -> list[AnalysisEngine]:
        return list(self._engines.values())

    def list_info(self) -> list[EngineInfo]:
        return [engine.get_info() for engine in self._engines.values()]

    def get(self, engine_id: str) -> AnalysisEngine:
        if engine_id not in self._engines:
            raise ServiceError(ErrorCode.ENGINE_NOT_FOUND, 404, engine_id)
        return self._engines[engine_id]
