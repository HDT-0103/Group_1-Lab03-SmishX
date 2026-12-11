"""Worker output schema, mapped to the web app's EvidenceItem / ExecutionStep (API_CONTRACT)."""
from typing import Any, Dict, List, Literal, Optional

from pydantic import BaseModel, Field

Status = Literal["ok", "failed", "skipped"]


class EvidenceItem(BaseModel):
    id: str
    kind: str          # sms_extraction | redirect_chain | page_text | domain_info | screenshot | brand_search | verdict
    source: str        # e.g. "requests.head", "jina-reader", "python-whois", "puppeteer", "llm"
    status: Status
    summary: str       # short public summary, never raw model reasoning
    url: Optional[str] = None                 # SMS URL this evidence belongs to (None: whole message)
    data: Optional[Dict[str, Any]] = None     # structured facts (contract 3.5); no raw HTML, no images


class ExecutionStep(BaseModel):
    name: str
    source: str
    status: Status
    summary: str
    latency_ms: int
    evidence_ids: List[str] = Field(default_factory=list)
    url_index: Optional[int] = None


class Verdict(BaseModel):
    # label is None when the model returned no usable decision; it is never inferred.
    label: Optional[Literal["phishing_or_spam", "legitimate"]] = None
    is_malicious: Optional[bool] = None
    confidence: Optional[float] = None   # the paper pipeline emits no confidence -> always None
    brand_impersonated: Optional[str] = None
    explanation: Optional[str] = None    # model's brief_reason
    user_explanation: Optional[str] = None
    advice: Optional[str] = None


class RunMetadata(BaseModel):
    run_id: str
    model: str
    endpoint_host: str
    code_commit: str
    timestamp_utc: str
    total_latency_ms: int
    params: Dict[str, Any]
    deviations: List[str]
    comparable_to_paper: bool = False
    llm_calls: int = 0                      # chat-completion attempts, incl. failed ones
    llm_errors: List[str] = Field(default_factory=list)   # provider error class names


class AnalysisResult(BaseModel):
    status: Literal["ok", "degraded", "failed"]   # degraded = verdict produced, some tool failed/skipped
    verdict: Verdict
    steps: List[ExecutionStep]
    evidence: List[EvidenceItem]
    metadata: RunMetadata
    error: Optional[str] = None
    # Raw decision fields for the v1 API (decision/explanation/advice). Excluded from the legacy
    # /analyze output, which never exposed rationales.
    detail: Dict[str, Any] = Field(default_factory=dict, exclude=True)


class AnalyzeRequest(BaseModel):
    text: str = Field(min_length=1, max_length=1000)


class ApproveRequest(BaseModel):
    approve_screenshots: bool = False   # True only after the user inspected the images
