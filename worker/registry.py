"""Model registry: which LLMs the backend can run, loaded from worker/models.yaml.

Every model is reached through an OpenAI-compatible endpoint, so main.py and its prompts stay
unchanged; only base_url / model / key differ. Keys are read from the environment, never from
the YAML file.
"""
import os
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional
from urllib.parse import urlsplit

import yaml

DEFAULT_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "models.yaml")
KINDS = ("local", "api")


class RegistryError(ValueError):
    """The registry file is invalid (raised at startup, never at request time)."""


@dataclass(frozen=True)
class ModelSpec:
    id: str
    display_name: str
    provider: str
    kind: str
    base_url: str
    model: str
    api_key_env: Optional[str] = None
    base_url_env: Optional[str] = None
    vision: bool = True
    json_mode: bool = True
    deadline_s: float = 300
    extra_body: Dict[str, Any] = field(default_factory=dict)
    enabled: bool = True
    benchmark: Optional[Dict[str, Any]] = None
    data_notice: Optional[str] = None
    # LLM requests per UTC day allowed by the provider's free tier (None: unknown / not tracked).
    # One analysis makes several requests (extraction, page summary, vision, decision, explanation).
    requests_per_day: Optional[int] = None
    # Timeout of ONE LLM call (default LLM_TIMEOUT_S, 60 s). Local models on a CPU need minutes for
    # the long final-decision prompt.
    call_timeout_s: Optional[float] = None

    def resolved_base_url(self, env=os.environ) -> str:
        if self.base_url_env and env.get(self.base_url_env):
            return env[self.base_url_env]
        return self.base_url

    def api_key(self, env=os.environ) -> str:
        if not self.api_key_env:
            return "ollama" if self.kind == "local" else ""
        v = (env.get(self.api_key_env) or "").strip()
        return "" if v.startswith("your_") else v

    def endpoint_host(self, env=os.environ) -> str:
        return urlsplit(self.resolved_base_url(env)).hostname or "unknown"

    def unavailable_reason(self, env=os.environ) -> Optional[str]:
        """None if the model can be called; otherwise a short public reason."""
        if not self.enabled:
            return "disabled"
        if self.kind == "api" and not self.api_key(env):
            return "not configured: missing API key"
        return None


@dataclass
class Registry:
    default_model: str
    models: Dict[str, ModelSpec]

    def get(self, model_id: str) -> Optional[ModelSpec]:
        return self.models.get(model_id)

    def enabled(self) -> List[ModelSpec]:
        return [m for m in self.models.values() if m.enabled]


_BOOL = ("vision", "json_mode", "enabled")
_REQUIRED = ("id", "display_name", "provider", "kind", "base_url", "model")


def _spec(raw: Dict[str, Any], i: int) -> ModelSpec:
    if not isinstance(raw, dict):
        raise RegistryError(f"models[{i}] must be a mapping")
    unknown = set(raw) - set(ModelSpec.__dataclass_fields__)
    if unknown:
        raise RegistryError(f"models[{i}]: unknown field(s) {sorted(unknown)}")
    for k in _REQUIRED:
        if not isinstance(raw.get(k), str) or not raw[k].strip():
            raise RegistryError(f"models[{i}]: '{k}' is required")
    if raw["kind"] not in KINDS:
        raise RegistryError(f"models[{i}]: kind must be one of {KINDS}")
    if raw["kind"] == "api" and not raw.get("api_key_env"):
        raise RegistryError(f"models[{i}] ({raw['id']}): api models need api_key_env")
    for k in _BOOL:
        if k in raw and not isinstance(raw[k], bool):
            raise RegistryError(f"models[{i}]: '{k}' must be true/false")
    if "deadline_s" in raw and not (isinstance(raw["deadline_s"], (int, float)) and raw["deadline_s"] > 0):
        raise RegistryError(f"models[{i}]: deadline_s must be a positive number")
    if raw.get("extra_body") is None:
        raw = {**raw, "extra_body": {}}
    if not isinstance(raw["extra_body"], dict):
        raise RegistryError(f"models[{i}]: extra_body must be a mapping")
    cts = raw.get("call_timeout_s")
    if cts is not None and not (isinstance(cts, (int, float)) and not isinstance(cts, bool) and cts > 0):
        raise RegistryError(f"models[{i}]: call_timeout_s must be a positive number or null")
    rpd = raw.get("requests_per_day")
    if rpd is not None and not (isinstance(rpd, int) and not isinstance(rpd, bool) and rpd > 0):
        raise RegistryError(f"models[{i}]: requests_per_day must be a positive integer or null")
    if raw.get("benchmark") is not None and not isinstance(raw["benchmark"], dict):
        raise RegistryError(f"models[{i}]: benchmark must be a mapping or null")
    return ModelSpec(**raw)


def load_registry(path: Optional[str] = None) -> Registry:
    path = path or os.getenv("MODELS_FILE") or DEFAULT_PATH
    try:
        with open(path, encoding="utf-8") as f:
            data = yaml.safe_load(f) or {}
    except OSError as e:
        raise RegistryError(f"cannot read model registry {path}: {type(e).__name__}")
    if not isinstance(data, dict) or not isinstance(data.get("models"), list) or not data["models"]:
        raise RegistryError("registry needs a non-empty 'models' list")
    specs: Dict[str, ModelSpec] = {}
    for i, raw in enumerate(data["models"]):
        s = _spec(raw, i)
        if s.id in specs:
            raise RegistryError(f"duplicate model id '{s.id}'")
        specs[s.id] = s
    default = os.getenv("DEFAULT_MODEL") or data.get("default_model")
    if default not in specs or not specs[default].enabled:
        raise RegistryError(f"default_model '{default}' must be an enabled model in the registry")
    return Registry(default_model=default, models=specs)
