"""All configuration comes from environment variables (see config.example.env). No secrets in code."""
import os
import subprocess
from dataclasses import dataclass
from typing import Optional
from urllib.parse import urlsplit


def _f(name: str, default: float) -> float:
    return float(os.getenv(name) or default)


def _i(name: str, default: int) -> int:
    return int(os.getenv(name) or default)


def _real(v: Optional[str]) -> str:
    v = (v or "").strip()
    return "" if (not v or v.startswith("your_")) else v


@dataclass
class Settings:
    llm_base_url: Optional[str]
    llm_model: str
    llm_api_key: str
    jina_api_key: str
    google_api_key: str
    google_cx: str
    worker_token: str
    # limits
    max_sms_chars: int = 1000
    max_urls: int = 3
    max_redirects: int = 5
    http_timeout_s: float = 10
    whois_timeout_s: float = 15
    llm_timeout_s: float = 60
    screenshot_timeout_s: float = 90
    max_screenshot_bytes: int = 8 * 1024 * 1024
    analysis_deadline_s: float = 300
    rate_limit_per_min: int = 6
    record_mode: bool = False
    crawler_script: str = ""
    code_commit: str = "unknown"

    @property
    def endpoint_host(self) -> str:
        return urlsplit(self.llm_base_url).hostname or "unknown" if self.llm_base_url else "api.openai.com"

    @property
    def has_google(self) -> bool:
        return bool(self.google_api_key and self.google_cx)


def _commit() -> str:
    env = os.getenv("GIT_COMMIT")
    if env:
        return env[:12]
    try:
        root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        sha = subprocess.run(["git", "rev-parse", "--short=12", "HEAD"], cwd=root, capture_output=True,
                             text=True, timeout=5).stdout.strip()
        dirty = subprocess.run(["git", "status", "--porcelain"], cwd=root, capture_output=True,
                               text=True, timeout=5).stdout.strip()
        return (sha + ("+dirty" if dirty else "")) if sha else "unknown"
    except Exception:
        return "unknown"


def load_settings() -> Settings:
    here = os.path.dirname(os.path.abspath(__file__))
    return Settings(
        llm_base_url=(os.getenv("LLM_BASE_URL") or None),
        llm_model=os.getenv("LLM_MODEL") or "gpt-4o",
        llm_api_key=os.getenv("LLM_API_KEY") or os.getenv("OPENAI_API_KEY") or "",
        jina_api_key=_real(os.getenv("JINA_API_KEY")),
        google_api_key=_real(os.getenv("GOOGLE_CLOUD_API_KEY")),
        google_cx=_real(os.getenv("GOOGLE_SEARCH_ENGINE_ID")),
        worker_token=os.getenv("WORKER_TOKEN") or "",
        max_urls=_i("MAX_URLS", 3),
        max_redirects=_i("MAX_REDIRECTS", 5),
        http_timeout_s=_f("HTTP_TIMEOUT_S", 10),
        whois_timeout_s=_f("WHOIS_TIMEOUT_S", 15),
        llm_timeout_s=_f("LLM_TIMEOUT_S", 60),
        screenshot_timeout_s=_f("SCREENSHOT_TIMEOUT_S", 90),
        analysis_deadline_s=_f("ANALYSIS_DEADLINE_S", 300),
        rate_limit_per_min=_i("RATE_LIMIT_PER_MIN", 6),
        record_mode=os.getenv("WORKER_RECORD") == "1",
        crawler_script=os.getenv("CRAWLER_SAFE_SCRIPT") or os.path.join(here, "crawler_safe.js"),
        code_commit=_commit(),
    )
