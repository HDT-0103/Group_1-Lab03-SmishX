import math
import os
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class Settings:
    allowed_origins: tuple[str, ...] = ()
    engine_timeout_seconds: float = 30
    max_concurrent_analyses: int = 4
    max_body_bytes: int = 65536
    research_artifact_path: Path | None = None
    production: bool = False
    frontend_dist_path: Path | None = None

    def __post_init__(self):
        if not math.isfinite(self.engine_timeout_seconds) or self.engine_timeout_seconds <= 0:
            raise ValueError("Engine timeout must be finite and positive.")
        if self.max_concurrent_analyses < 1 or self.max_body_bytes < 1:
            raise ValueError("Capacity and body limit must be positive.")
        if "*" in self.allowed_origins:
            raise ValueError("Use explicit allowed origins.")
        if self.production and (self.allowed_origins or self.frontend_dist_path is None):
            raise ValueError("Production requires a frontend build and same-origin requests.")

    @classmethod
    def from_env(cls) -> "Settings":
        artifact_path = os.getenv("RESEARCH_ARTIFACT_PATH")
        frontend_path = os.getenv("FRONTEND_DIST_PATH")
        environment = os.getenv("APP_ENV", "development")
        if environment not in {"development", "production"}:
            raise ValueError("APP_ENV must be development or production.")
        return cls(
            allowed_origins=tuple(
                origin.strip()
                for origin in os.getenv("ALLOWED_ORIGINS", "").split(",")
                if origin.strip()
            ),
            engine_timeout_seconds=float(os.getenv("ENGINE_TIMEOUT_SECONDS", "30")),
            max_concurrent_analyses=int(os.getenv("MAX_CONCURRENT_ANALYSES", "4")),
            research_artifact_path=Path(artifact_path) if artifact_path else None,
            production=environment == "production",
            frontend_dist_path=Path(frontend_path) if frontend_path else None,
        )
