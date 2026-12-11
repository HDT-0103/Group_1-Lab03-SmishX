"""API v1 response models and builders (B4). Contract: docs/api-contract.md, sections 1A, 2 and 3.

The pipeline's internal result (worker.schema.AnalysisResult + Recorder) is mapped here to the
public shape: decision / explanation / advice (the paper's three parts) plus supporting evidence.
Every string leaving this module passes through `plain()`: no HTML, no control or bidi characters.
"""
import re
import unicodedata
from datetime import datetime, timezone
from typing import Any, Dict, List, Literal, Optional

from pydantic import BaseModel, ConfigDict

from .jobs import Job, JobError, JobManager, ModelState
from .registry import ModelSpec, Registry
from .schema import EvidenceItem, ExecutionStep

SCHEMA_VERSION = "1.0"
ENGINE_ID = "smishx-agent"
ENGINE_SEMVER = "1.0.0"
TAXONOMY = "smishx-binary-v1"
LABELS = ["phishing_or_spam", "legitimate"]
METHOD = "smishx-llm-agent"
POLL_AFTER_MS = 2000

LIMIT_MESSAGE, LIMIT_BRIEF, LIMIT_REPORT, LIMIT_ADVICE, LIMIT_SUMMARY = 1200, 600, 2000, 300, 300

ERROR_MESSAGES = {
    "LLM_QUOTA_EXCEEDED": "The model's free quota is used up. Try again later or choose another model.",
    "LLM_PROVIDER_ERROR": "The model provider returned an error.",
    "LLM_INVALID_OUTPUT": "The model did not return a valid decision.",
    "DEADLINE_EXCEEDED": "The analysis took too long and was stopped.",
    "CANCELLED": "The analysis was cancelled.",
    "INTERNAL": "Internal error.",
}

# ------------------------------------------------------------------ plain-text guard
_TAG = re.compile(r"<\s*/?\s*[A-Za-z!?][^<>]{0,2000}>")   # tags/comments/doctype, not "1 < 2 > 0"
_BIDI = dict.fromkeys(map(ord, "‎‏‪‫‬‭‮⁦⁧⁨⁩"))


def plain(s: Any, limit: Optional[int] = None) -> Any:
    """Plain text only: strip HTML tags, control/format characters and bidi overrides; collapse
    whitespace; cut to `limit` characters. Non-strings are returned unchanged."""
    if not isinstance(s, str):
        return s
    s = _TAG.sub(" ", s).translate(_BIDI)
    s = "".join(ch if ch in "\n\t" or unicodedata.category(ch)[0] != "C" else " " for ch in s)
    s = s.replace("<", "‹").replace(">", "›")       # any leftover angle brackets cannot form markup
    s = " ".join(s.split())
    if limit is not None and len(s) > limit:
        s = s[: limit - 1].rstrip() + "…"
    return s


def deep_plain(v: Any) -> Any:
    if isinstance(v, str):
        return plain(v)
    if isinstance(v, list):
        return [deep_plain(x) for x in v]
    if isinstance(v, dict):
        return {k: deep_plain(x) for k, x in v.items()}
    return v


# ------------------------------------------------------------------ models
class _M(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Decision(_M):
    label: Literal["phishing_or_spam", "legitimate"]
    is_malicious: bool
    taxonomy_version: str = TAXONOMY
    scores: None = None
    brand_impersonated: Optional[str] = None
    urls: List[str] = []


class Explanation(_M):
    message: Optional[str] = None
    brief_reason: Optional[str] = None
    detailed_report: Optional[str] = None
    evidence_ids: List[str] = []
    method: str = METHOD


class Advice(_M):
    items: List[str] = []


EvidenceKind = Literal["sms_extraction", "redirect_chain", "page_text", "page_summary", "domain_info",
                       "screenshot", "screenshot_description", "brand_search"]


class EvidenceV1(_M):
    id: str
    kind: EvidenceKind
    source: str
    status: Literal["available", "unavailable", "error"]
    url: Optional[str] = None
    fed_to_model: bool
    summary: str
    data: Optional[Dict[str, Any]] = None


StepName = Literal["extract_urls_brands", "redirect_chain", "page_text", "page_summary", "domain_info",
                   "screenshot_capture", "screenshot_description", "brand_search", "final_decision",
                   "user_explanation"]


class TraceStep(_M):
    id: str
    name: StepName
    source: str
    status: Literal["completed", "failed", "skipped", "timeout"]
    url_index: Optional[int] = None
    summary: str
    latency_ms: Optional[int] = None
    evidence_ids: List[str] = []


class Provenance(_M):
    source: Literal["live", "recorded"] = "live"
    model: str
    provider: str
    endpoint_host: str
    code_commit: str
    run_at: str
    comparable_to_paper: bool = False
    params: Dict[str, Any]
    deviations: List[str]
    llm_calls: int
    llm_errors: List[str]


class ErrorInfo(_M):
    code: str
    message: str
    retry_after_s: Optional[int] = None
    reason: Optional[str] = None


class Analysis(_M):
    schema_version: str = SCHEMA_VERSION
    analysis_id: str
    engine_id: str = ENGINE_ID
    engine_version: str
    model: str
    status: Literal["pending", "running", "completed", "partial", "error"]
    current_step: Optional[StepName] = None
    queue_position: Optional[int] = None
    poll_after_ms: int = POLL_AFTER_MS
    created_at: str
    updated_at: str
    expires_at: str
    latency_ms: Optional[int] = None
    decision: Optional[Decision] = None
    explanation: Optional[Explanation] = None
    advice: Optional[Advice] = None
    evidence: List[EvidenceV1] = []
    execution_trace: List[TraceStep] = []
    warnings: List[str] = []
    provenance: Optional[Provenance] = None
    error: Optional[ErrorInfo] = None


class Accepted(_M):
    schema_version: str = SCHEMA_VERSION
    analysis_id: str
    status: Literal["pending", "running", "completed", "partial", "error"]
    model: str
    queue_position: Optional[int] = None
    poll_after_ms: int = POLL_AFTER_MS
    created_at: str
    expires_at: str


class CancelAccepted(_M):
    schema_version: str = SCHEMA_VERSION
    analysis_id: str
    status: Literal["pending", "running", "completed", "partial", "error"]


class ErrorBody(_M):
    schema_version: str = SCHEMA_VERSION
    error: ErrorInfo


class EngineLimits(_M):
    daily_jobs_limit: int
    daily_jobs_remaining: int
    resets_at: str


class Engine(_M):
    schema_version: str = SCHEMA_VERSION
    engine_id: str = ENGINE_ID
    name: str = "SmishX (LLM agent)"
    version: str
    taxonomy_version: str = TAXONOMY
    labels: List[str] = LABELS
    capabilities: List[str] = ["url_analysis", "domain_info", "page_text", "screenshot_analysis",
                               "brand_search", "user_explanation"]
    max_text_codepoints: int
    ready: bool
    mode: Literal["live", "recorded", "not_ready"]
    reason: Optional[str] = None
    default_model: Optional[str] = None
    limits: EngineLimits


class Quota(_M):
    requests_per_day: Optional[int] = None
    remaining_today_estimate: Optional[int] = None
    resets_at: Optional[str] = None


class ModelInfo(_M):
    model_id: str
    display_name: str
    provider: str
    kind: Literal["api", "local"]
    capabilities: List[str]
    ready: bool
    status: Literal["available", "rate_limited", "unavailable"]
    reason: Optional[str] = None
    quota: Optional[Quota] = None
    benchmark: Optional[Dict[str, Any]] = None
    data_notice: Optional[str] = None


class Models(_M):
    schema_version: str = SCHEMA_VERSION
    default_model: Optional[str] = None
    models: List[ModelInfo]


# ------------------------------------------------------------------ helpers
def iso(ts: float) -> str:
    return datetime.fromtimestamp(ts, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def engine_version(code_commit: str) -> str:
    return f"{ENGINE_SEMVER}+{code_commit}"


def _ev_id(old: str) -> str:
    return "ev_" + old[2:] if old.startswith("ev") and not old.startswith("ev_") else old


_NO_DATA = ("does not resolve", "no record", "no response", "HTTP 404", "HTTP 410", "no screenshot",
            "skipped")


def _ev_status(e: EvidenceItem) -> str:
    if e.status == "ok":
        return "available"
    if e.status == "skipped" or any(p in e.summary for p in _NO_DATA):
        return "unavailable"
    return "error"


# Which evidence reaches the final detection prompt (main._build_detection_prompt):
# the extraction (URLs), redirect chain, page SUMMARY (not raw text), WHOIS, screenshot DESCRIPTION
# (not the image) and brand search results.
_FED_KINDS = {"sms_extraction", "redirect_chain", "page_summary", "domain_info", "screenshot_description",
              "brand_search"}


def evidence_v1(items: List[EvidenceItem]) -> List[EvidenceV1]:
    out = []
    for e in items:
        if e.kind not in EvidenceKind.__args__:      # e.g. legacy "verdict" evidence is not public
            continue
        status = _ev_status(e)
        data = deep_plain(e.data) if e.data is not None else None
        if e.kind == "screenshot":
            data = {"captured": status == "available"}
        out.append(EvidenceV1(id=_ev_id(e.id), kind=e.kind, source=e.source, status=status,
                              url=plain(e.url, 2048) if e.url else None,
                              fed_to_model=(status == "available" and e.kind in _FED_KINDS),
                              summary=plain(e.summary, LIMIT_SUMMARY) or status, data=data))
    return out


def _trace_status(s: ExecutionStep) -> str:
    if s.status == "ok":
        return "completed"
    if s.status == "skipped" and "deadline" in s.summary:
        return "timeout"
    return "failed" if s.status == "failed" else "skipped"


def trace_v1(steps: List[ExecutionStep], published: Optional[set] = None) -> List[TraceStep]:
    """`published`: ids of the evidence actually returned; references to anything else are dropped."""
    def ids(s):
        out = [_ev_id(x) for x in s.evidence_ids]
        return [x for x in out if published is None or x in published]
    return [TraceStep(id=f"st_{i}", name=s.name, source=s.source, status=_trace_status(s),
                      url_index=s.url_index, summary=plain(s.summary, LIMIT_SUMMARY) or s.status,
                      latency_ms=s.latency_ms, evidence_ids=ids(s))
            for i, s in enumerate(steps, 1) if s.name in StepName.__args__]


def _in_step_order(steps: List[ExecutionStep], items: List[EvidenceItem]):
    """Number evidence in the order of the steps that produced it (a nested step such as
    page_summary finishes before its parent page_text, so raw ids are in finish order)."""
    order = [i for s in steps for i in s.evidence_ids]
    order += [e.id for e in items if e.id not in order]
    new = {old: f"ev{n}" for n, old in enumerate(order, 1)}
    by_id = {e.id: e for e in items}
    items = [by_id[o].model_copy(update={"id": new[o]}) for o in order if o in by_id]
    steps = [s.model_copy(update={"evidence_ids": [new[i] for i in s.evidence_ids if i in new]}) for s in steps]
    return steps, items


def _advice_items(raw: Any) -> List[str]:
    items = raw if isinstance(raw, list) else [raw]
    out = [plain(x, LIMIT_ADVICE) for x in items if isinstance(x, str) and x.strip()]
    return [x for x in out if x and x.lower() not in ("non", "none", "n/a")]


def _warnings(job: Job, steps: List[ExecutionStep]) -> List[str]:
    w = []
    if job.from_cache:
        w.append("cached result")
    for s in steps:
        if s.status == "skipped" and "cancelled" not in s.summary and "deadline" not in s.summary:
            msg = plain(f"{s.name.replace('_', ' ').capitalize()}: {s.summary}", LIMIT_SUMMARY)
            if msg not in w:
                w.append(msg)
    return w


# ------------------------------------------------------------------ builders
def analysis_view(job: Job, mgr: JobManager) -> Analysis:
    spec = mgr.registry.get(job.model_id)
    commit = mgr.cfg.code_commit
    res = job.result
    if res is not None:
        steps, items = res.steps, res.evidence
    elif job.rec is not None:
        steps, items = job.rec.steps, job.rec.evidence
    else:
        steps, items = [], []
    steps, items = _in_step_order(steps, items)
    evidence = evidence_v1(items)

    decision = explanation = advice = provenance = error = None
    if res is not None and job.status in ("completed", "partial"):
        d = res.detail
        decision = Decision(label=res.verdict.label, is_malicious=bool(res.verdict.is_malicious),
                            brand_impersonated=plain(res.verdict.brand_impersonated, 120),
                            urls=[plain(u, 2048) for u in d.get("urls", [])])
        explanation = Explanation(
            message=plain(d.get("user_friendly"), LIMIT_MESSAGE) or None,
            brief_reason=plain(d.get("brief_reason"), LIMIT_BRIEF) or None,
            detailed_report=plain(d.get("rationales"), LIMIT_REPORT) or None,
            evidence_ids=[e.id for e in evidence if e.fed_to_model])
        advice = Advice(items=_advice_items(d.get("advice")))
    if res is not None:
        m = res.metadata
        provenance = Provenance(
            model=job.model_id, provider=spec.provider if spec else "unknown", endpoint_host=m.endpoint_host,
            code_commit=m.code_commit, run_at=m.timestamp_utc, comparable_to_paper=False,
            params=deep_plain(m.params), deviations=[plain(x) for x in m.deviations],
            llm_calls=m.llm_calls, llm_errors=[plain(x, 80) for x in m.llm_errors])
    if job.status == "error":
        code = job.error_code or "INTERNAL"
        error = ErrorInfo(code=code, message=ERROR_MESSAGES.get(code, ERROR_MESSAGES["INTERNAL"]))

    return Analysis(
        analysis_id=job.id, engine_version=engine_version(commit), model=job.model_id, status=job.status,
        current_step=(job.rec.current_step if job.status == "running" and job.rec is not None else None),
        queue_position=mgr.queue_position(job), created_at=iso(job.created_at), updated_at=iso(job.updated_at),
        expires_at=iso(mgr.expires_at(job)),
        latency_ms=(res.metadata.total_latency_ms if res is not None else None),
        decision=decision, explanation=explanation, advice=advice, evidence=evidence,
        execution_trace=trace_v1(steps, {e.id for e in evidence}), warnings=_warnings(job, steps), provenance=provenance, error=error)


def accepted_view(job: Job, mgr: JobManager) -> Accepted:
    return Accepted(analysis_id=job.id, status=job.status, model=job.model_id,
                    queue_position=mgr.queue_position(job), created_at=iso(job.created_at),
                    expires_at=iso(mgr.expires_at(job)))


def error_body(e: JobError) -> ErrorBody:
    return ErrorBody(error=ErrorInfo(code=e.code, message=plain(e.message, 300), retry_after_s=e.retry_after_s,
                                     reason=plain(e.reason, 300) if e.reason else None))


def engine_view(mgr: JobManager, mode: str = "live", reason: Optional[str] = None) -> Engine:
    remaining, reset_in = mgr.daily_remaining()
    states = [mgr.model_state(m) for m in mgr.registry.enabled()]
    ready = mode != "not_ready" and any(s.ready for s in states)
    if not ready and reason is None:
        reason = ("all models are rate limited; try again later" if any(s.status == "rate_limited" for s in states)
                  else "no model is available")
    return Engine(version=engine_version(mgr.cfg.code_commit), max_text_codepoints=mgr.limits.max_text_codepoints,
                  ready=ready, mode=mode if ready else "not_ready",
                  reason=None if ready else reason,
                  default_model=mgr.registry.default_model,
                  limits=EngineLimits(daily_jobs_limit=mgr.limits.global_daily, daily_jobs_remaining=remaining,
                                      resets_at=iso(mgr.clock() + reset_in)))


def model_info(spec: ModelSpec, state: ModelState) -> ModelInfo:
    caps = (["vision"] if spec.vision else []) + (["json_mode"] if spec.json_mode else [])
    quota = None
    if spec.kind != "local":
        quota = Quota(requests_per_day=state.requests_per_day, remaining_today_estimate=state.remaining_today_estimate,
                      resets_at=iso(state.resets_at) if state.resets_at else None)
    return ModelInfo(model_id=spec.id, display_name=spec.display_name, provider=spec.provider, kind=spec.kind,
                     capabilities=caps, ready=state.ready, status=state.status, reason=plain(state.reason),
                     quota=quota, benchmark=spec.benchmark, data_notice=spec.data_notice)


def models_view(mgr: JobManager) -> Models:
    reg = mgr.registry
    return Models(default_model=reg.default_model,
                  models=[model_info(m, mgr.model_state(m)) for m in reg.enabled()])
