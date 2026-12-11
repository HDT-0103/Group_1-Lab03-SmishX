"""Runs one analysis end-to-end and builds the AnalysisResult (steps, evidence, metadata)."""
import glob
import json
import os
import shutil
import tempfile
import uuid
from datetime import datetime, timezone
from typing import Dict, Optional, Tuple

from .detector import FRIENDLY_FAILED, WorkerDetector
from .recorder import Recorder, short
from .schema import AnalysisResult, RunMetadata, Verdict
from .settings import Settings

PAPER_MODEL = "gpt-4o"


def deviations(cfg: Settings, rec_steps, det: Optional[WorkerDetector]) -> list:
    d = []
    if cfg.llm_model != PAPER_MODEL or cfg.endpoint_host != "api.openai.com":
        d.append(f"LLM is '{cfg.llm_model}' via {cfg.endpoint_host}, not GPT-4o: results are NOT directly "
                 "comparable with the paper.")
    d.append("Prompts, pipeline order and decision logic are those of main.py (branch Tri_Test_Models, "
             "unmodified); that branch retries LLM calls up to 3 times, the last one without JSON mode.")
    d.append("Redirect chain/URL expansion follow redirects manually (max %d hops, %ss timeout per request) "
             "with SSRF validation of every hop; the paper code follows redirects without these limits."
             % (cfg.max_redirects, cfg.http_timeout_s))
    if not cfg.llm_vision:
        d.append("The selected model has no image input: screenshot capture and description were skipped.")
    elif cfg.screenshot_provider == "jina":
        d.append("Screenshots are rendered by Jina Reader (X-Return-Format: screenshot) instead of a local "
                 "Puppeteer browser; images are downscaled by main._fit_image before the vision call.")
    else:
        d.append("Screenshots use worker/crawler_safe.js (same crawlee launchPuppeteer) with request "
                 "interception, download denial and a page-height cap, instead of crawler.js; images are "
                 "downscaled by main._fit_image before the vision call.")
    if not cfg.llm_json_mode:
        d.append("JSON mode is not sent to this model (unsupported); main.py parses plain-text JSON answers.")
    if cfg.llm_extra_body:
        d.append("Extra request options for this model: %s." % ", ".join(sorted(cfg.llm_extra_body)))
    d.append("Per-tool timeouts, max %d URLs per SMS, SMS limited to %d characters, overall deadline %ss."
             % (cfg.max_urls, cfg.max_sms_chars, cfg.analysis_deadline_s))
    if not cfg.jina_api_key:
        d.append("No Jina API key: Jina Reader called anonymously (lower rate limit).")
    if not cfg.has_google:
        d.append("Brand search skipped (no Google key): the final prompt receives an empty result list "
                 "for the brand-domain search, unlike the paper.")
    if det is not None and det.urls_from_text:
        d.append("Backend fallback (not in the paper): the model's extraction missed %d link(s) written in "
                 "the SMS; they were taken from the SMS text and analysed (URL_FALLBACK=0 turns this off)."
                 % len(det.urls_from_text))
    if det is not None and det.extraction_normalized:
        d.append("The model's URL/brand extraction was structurally normalized (type/cap fixes only).")
    if any(s.status == "failed" for s in rec_steps):
        d.append("Some tools failed (see steps); the pipeline continued as in the original code.")
    d.append("The pipeline outputs no confidence score; confidence is null.")
    return d


def run_analysis(sms: str, cfg: Settings, rec: Optional[Recorder] = None) -> Tuple[AnalysisResult, Dict[str, bytes]]:
    """Returns (result, screenshots{filename: png bytes}). The SMS is never written outside a
    temp dir that is removed before returning. Pass `rec` to watch progress or cancel (job API)."""
    rec = rec or Recorder(cfg.analysis_deadline_s)
    run_id = uuid.uuid4().hex[:12]
    tmp = tempfile.mkdtemp(prefix="smishx_")
    det: Optional[WorkerDetector] = None
    analysis: Dict = {}
    shots: Dict[str, bytes] = {}
    error: Optional[str] = None
    try:
        try:
            det = WorkerDetector(cfg, rec)
            det.detect_sms_phishing(sms, tmp)
            with open(os.path.join(tmp, "analysis_output.json"), encoding="utf-8") as f:
                analysis = json.load(f)
        except Exception as e:  # noqa: BLE001 - only the class name is exposed
            error = f"pipeline aborted: {type(e).__name__}"
        for path in glob.glob(os.path.join(tmp, "screenshot_*.png")):
            with open(path, "rb") as f:
                shots[os.path.basename(path)] = f.read()
    finally:
        shutil.rmtree(tmp, ignore_errors=True)

    res_raw = analysis.get("detect_result") or {}
    verdict = Verdict()
    if det is not None and det.verdict_ok:
        cat = res_raw["category"]
        brand = res_raw.get("brand_impersonated", res_raw.get("brand\\_impersonated"))
        verdict = Verdict(
            label="phishing_or_spam" if cat else "legitimate",
            is_malicious=cat,
            confidence=None,
            brand_impersonated=None if brand in (None, "", "non", "None") else short(brand, 80),
            explanation=short(res_raw["brief_reason"], 400) if res_raw.get("brief_reason") else None,
            user_explanation=(short(analysis.get("user_friendly_output", ""), 600)
                              if det.friendly_ok and analysis.get("user_friendly_output") not in (None, FRIENDLY_FAILED)
                              else None),
            advice=short(res_raw["advice"], 300) if res_raw.get("advice") else None,
        )
    elif error is None:
        error = "model returned no valid decision"

    steps = rec.steps
    status = "failed" if verdict.label is None else ("ok" if all(s.status == "ok" for s in steps) else "degraded")
    meta = RunMetadata(
        run_id=run_id, model=cfg.llm_model, endpoint_host=cfg.endpoint_host, code_commit=cfg.code_commit,
        timestamp_utc=datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        total_latency_ms=rec.total_ms(),
        params={"model_id": cfg.model_id or cfg.llm_model, "provider": cfg.provider or None,
                "screenshot_provider": cfg.screenshot_provider if cfg.llm_vision else "skipped",
                "url_fallback": cfg.url_fallback,
                "max_urls": cfg.max_urls, "max_redirects": cfg.max_redirects,
                "http_timeout_s": cfg.http_timeout_s, "llm_timeout_s": cfg.llm_timeout_s,
                "whois_timeout_s": cfg.whois_timeout_s, "screenshot_timeout_s": cfg.screenshot_timeout_s,
                "analysis_deadline_s": cfg.analysis_deadline_s, "has_jina_key": bool(cfg.jina_api_key),
                "has_google_key": cfg.has_google},
        deviations=deviations(cfg, steps, det),
        comparable_to_paper=False,
        llm_calls=det.llm_calls if det is not None else 0,
        llm_errors=list(det.llm_errors) if det is not None else [],
    )
    detail: Dict = {}
    if det is not None:
        detail = {"urls": list(det.extracted_urls), "brands": list(det.extracted_brands)}
        if det.verdict_ok:
            detail.update({
                "brand_impersonated": verdict.brand_impersonated,
                "brief_reason": res_raw.get("brief_reason"),
                "rationales": res_raw.get("rationales"),
                "advice": res_raw.get("advice"),
                "user_friendly": (analysis.get("user_friendly_output")
                                  if det.friendly_ok and analysis.get("user_friendly_output") != FRIENDLY_FAILED
                                  else None),
            })
    return AnalysisResult(status=status, verdict=verdict, steps=steps, evidence=rec.evidence,
                          metadata=meta, error=error, detail=detail), shots
