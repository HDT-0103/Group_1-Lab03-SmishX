import math
import os
from dataclasses import dataclass, field
from pathlib import Path
from urllib.parse import urlsplit

LOOPBACK_HOSTS = {"localhost", "127.0.0.1", "::1"}


def _backend_url(raw: str | None) -> str | None:
    """Accept the origin with or without the contract's `/v1` suffix; the client appends it."""
    value = (raw or "").strip().rstrip("/")
    if value.endswith("/v1"):
        value = value[:-3].rstrip("/")
    return value or None


@dataclass(frozen=True)
class Settings:
    allowed_origins: tuple[str, ...] = ()
    engine_timeout_seconds: float = 30
    max_concurrent_analyses: int = 4
    max_body_bytes: int = 65536
    research_artifact_path: Path | None = None
    production: bool = False
    frontend_dist_path: Path | None = None
    # SmishX worker (server-only). Without a URL or recorded-runs path the engine stays not-ready.
    smishx_worker_url: str | None = None
    smishx_worker_token: str | None = field(default=None, repr=False)
    smishx_recorded_runs_path: Path | None = None
    smishx_timeout_seconds: float = 90
    smishx_health_ttl_seconds: float = 5
    # SmishX async backend (server-only, contract v1). URL, token and salt never reach the browser.
    smishx_backend_url: str | None = None
    smishx_backend_token: str | None = field(default=None, repr=False)
    smishx_client_id_salt: str | None = field(default=None, repr=False)
    smishx_backend_timeout_seconds: float = 10
    smishx_backend_connect_timeout_seconds: float = 3
    # Number of trusted reverse proxies in front of the app; 0 ignores X-Forwarded-For.
    trusted_proxy_hops: int = 0

    def __post_init__(self):
        if not math.isfinite(self.engine_timeout_seconds) or self.engine_timeout_seconds <= 0:
            raise ValueError("Engine timeout must be finite and positive.")
        if self.max_concurrent_analyses < 1 or self.max_body_bytes < 1:
            raise ValueError("Capacity and body limit must be positive.")
        if "*" in self.allowed_origins:
            raise ValueError("Use explicit allowed origins.")
        if self.production and (self.allowed_origins or self.frontend_dist_path is None):
            raise ValueError("Production requires a frontend build and same-origin requests.")
        for value in (self.smishx_timeout_seconds, self.smishx_health_ttl_seconds):
            if not math.isfinite(value) or value <= 0:
                raise ValueError("SmishX timeouts must be finite and positive.")
        if self.smishx_worker_url is not None:
            parts = urlsplit(self.smishx_worker_url)
            if (
                parts.scheme not in {"http", "https"}
                or not parts.hostname
                or parts.username
                or parts.password
                or parts.query
                or parts.fragment
            ):
                raise ValueError("SMISHX_WORKER_URL must be a plain http(s) URL.")
            if not self.smishx_worker_token:
                raise ValueError("SMISHX_WORKER_TOKEN is required with SMISHX_WORKER_URL.")
            if parts.scheme == "http" and parts.hostname not in LOOPBACK_HOSTS:
                raise ValueError("The worker token must not travel over plain http off-host.")

        if self.smishx_backend_url is not None:
            parts = urlsplit(self.smishx_backend_url)
            if (
                parts.scheme not in {"http", "https"}
                or not parts.hostname
                or parts.username
                or parts.password
                or parts.query
                or parts.fragment
            ):
                raise ValueError("SMISHX_BACKEND_URL must be a plain http(s) URL.")
            if not self.smishx_backend_token:
                raise ValueError("SMISHX_BACKEND_TOKEN is required with SMISHX_BACKEND_URL.")
            if not self.smishx_client_id_salt or len(self.smishx_client_id_salt) < 16:
                raise ValueError("SMISHX_CLIENT_ID_SALT (16+ characters) is required.")
            if parts.scheme == "http" and parts.hostname not in LOOPBACK_HOSTS:
                raise ValueError("The backend token must not travel over plain http off-host.")
        for value in (
            self.smishx_backend_timeout_seconds,
            self.smishx_backend_connect_timeout_seconds,
        ):
            if not math.isfinite(value) or value <= 0:
                raise ValueError("SmishX backend timeouts must be finite and positive.")
        if not 0 <= self.trusted_proxy_hops <= 5:
            raise ValueError("TRUSTED_PROXY_HOPS must be between 0 and 5.")

    @classmethod
    def from_env(cls) -> "Settings":
        artifact_path = os.getenv("RESEARCH_ARTIFACT_PATH")
        frontend_path = os.getenv("FRONTEND_DIST_PATH")
        recorded_path = os.getenv("SMISHX_RECORDED_RUNS_PATH")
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
            smishx_worker_url=(os.getenv("SMISHX_WORKER_URL") or "").strip().rstrip("/") or None,
            smishx_worker_token=os.getenv("SMISHX_WORKER_TOKEN") or None,
            smishx_recorded_runs_path=Path(recorded_path) if recorded_path else None,
            smishx_timeout_seconds=float(os.getenv("SMISHX_TIMEOUT_SECONDS", "90")),
            smishx_health_ttl_seconds=float(os.getenv("SMISHX_HEALTH_TTL_SECONDS", "5")),
            smishx_backend_url=_backend_url(os.getenv("SMISHX_BACKEND_URL")),
            smishx_backend_token=os.getenv("SMISHX_BACKEND_TOKEN") or None,
            smishx_client_id_salt=os.getenv("SMISHX_CLIENT_ID_SALT") or None,
            smishx_backend_timeout_seconds=float(os.getenv("SMISHX_BACKEND_TIMEOUT_SECONDS", "10")),
            smishx_backend_connect_timeout_seconds=float(
                os.getenv("SMISHX_BACKEND_CONNECT_TIMEOUT_SECONDS", "3")
            ),
            trusted_proxy_hops=int(os.getenv("TRUSTED_PROXY_HOPS", "0")),
        )
