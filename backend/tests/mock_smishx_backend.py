"""SMISHX_BACKEND_TEST_ONLY — a fake SmishX backend (contract v1) for tests and Playwright.

Never imported by application code. Every payload here is a fictional fixture built from the
examples in the contract document; nothing is a real model result. The scenario of a job is picked
by a marker inside the SMS text: `[scenario:<name>]` (default: `completed`).

Run for the browser tests:  uvicorn mock_smishx_backend:app --app-dir backend/tests --port 8765
"""

import asyncio
import re
import secrets

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

TOKEN = "TEST-ONLY-BACKEND-TOKEN"
SCENARIO = re.compile(r"\[scenario:([a-z0-9_]+)\]")
NOW = "2026-12-09T12:00:00Z"
EXPIRES = "2026-12-09T13:00:00Z"
XSS = '<img src=x onerror="window.__pwned=1">'
SCRIPT = "<script>window.__pwned=1</script>"

MODELS = [
    {
        "model_id": "gemini-3.5-flash",
        "display_name": "Gemini 3.5 Flash",
        "provider": "google-ai-studio",
        "kind": "api",
        "capabilities": ["vision", "json_mode"],
        "ready": True,
        "status": "available",
        "reason": None,
        "quota": {"requests_per_day": None, "remaining_today_estimate": None, "resets_at": None},
        "benchmark": None,
        "data_notice": "Free tier: the provider may use inputs to improve its products.",
    },
    {
        "model_id": "qwen3-vl-8b",
        "display_name": "Qwen3-VL 8B (local)",
        "provider": "ollama",
        "kind": "local",
        "capabilities": ["vision", "json_mode"],
        "ready": True,
        "status": "available",
        "reason": None,
        "quota": None,
        "benchmark": {
            "dataset": "SmishX dataset (1,200 SMS, data/dataset.csv)",
            "n": 1200,
            "positive_class": "phishing_or_spam",
            "accuracy": 0.9075,
            "precision": 0.8938,
            "recall": 0.9170,
            "f1": 0.9052,
            "measured_with": "Ollama qwen3-vl:8b-instruct, ctx 8192, Kaggle 2xT4",
            "same_setup_as_served": True,
            "source": "experiments/benchmark_summary.json",
        },
        "data_notice": None,
    },
    {
        "model_id": "gemma3-12b",
        "display_name": "Gemma 3 12B (OpenRouter)",
        "provider": "openrouter",
        "kind": "api",
        "capabilities": ["vision", "json_mode"],
        "ready": True,
        "status": "available",
        "reason": None,
        "quota": None,
        "benchmark": {
            "dataset": "SmishX dataset (1,200 SMS, data/dataset.csv)",
            "n": 1200,
            "positive_class": "phishing_or_spam",
            "accuracy": 0.8375,
            "precision": 0.7,
            "recall": 0.95,
            "f1": 0.8,
            "measured_with": "Ollama gemma3:12b on Kaggle",
            "same_setup_as_served": False,
        },
        "data_notice": None,
    },
    {
        "model_id": "groq-gpt-oss-20b",
        "display_name": "GPT-OSS 20B (Groq)",
        "provider": "groq",
        "kind": "api",
        "capabilities": ["json_mode"],
        "ready": False,
        "status": "rate_limited",
        "reason": "Per-minute token quota used up.",
        "quota": {
            "requests_per_day": 1000,
            "remaining_today_estimate": 0,
            "resets_at": "2026-12-10T00:00:00Z",
        },
        "benchmark": None,
        "data_notice": None,
    },
    {
        "model_id": "cf-llama-3.2-11b-vision",
        "display_name": "Llama 3.2 11B Vision (Cloudflare)",
        "provider": "cloudflare",
        "kind": "api",
        "capabilities": ["vision"],
        "ready": False,
        "status": "unavailable",
        "reason": "Not configured.",
        "quota": None,
        "benchmark": None,
        "data_notice": None,
    },
]

ENGINE = {
    "schema_version": "1.0",
    "engine_id": "smishx-agent",
    "name": "SmishX (LLM agent)",
    "version": "1.0.0+1261e6a0b2c3",
    "taxonomy_version": "smishx-binary-v1",
    "labels": ["phishing_or_spam", "legitimate"],
    "capabilities": [
        "url_analysis",
        "domain_info",
        "page_text",
        "brand_search",
        "user_explanation",
    ],
    "max_text_codepoints": 1000,
    "ready": True,
    "mode": "live",
    "reason": None,
    "default_model": "gemini-3.5-flash",
    "limits": {
        "daily_jobs_limit": 300,
        "daily_jobs_remaining": 250,
        "resets_at": "2026-12-10T00:00:00Z",
    },
}


def error_body(code: str, message: str, retry: int | None = None, reason: str | None = None):
    return {
        "schema_version": "1.0",
        "error": {"code": code, "message": message, "retry_after_s": retry, "reason": reason},
    }


def evidence(brand_search_ok: bool, hostile: bool = False):
    items = [
        {
            "id": "ev_1",
            "kind": "sms_extraction",
            "source": "llm",
            "status": "available",
            "url": None,
            "fed_to_model": True,
            "summary": "1 URL, brand: US POSTAL",
            "data": {"urls": ["https://dik.si/postal"], "brands": ["US POSTAL"]},
        },
        {
            "id": "ev_2",
            "kind": "redirect_chain",
            "source": "requests.head",
            "status": "available",
            "url": "https://dik.si/postal",
            "fed_to_model": True,
            "summary": "dik.si → example-track.top (2 hops)",
            "data": {
                "hops": [
                    {"host": "dik.si", "status": 301},
                    {"host": "example-track.top", "status": 200},
                ],
                "final_url": "https://example-track.top/",
            },
        },
        {
            "id": "ev_3",
            "kind": "domain_info",
            "source": "python-whois",
            "status": "available",
            "url": "https://dik.si/postal",
            "fed_to_model": True,
            "summary": "example-track.top registered 3 days ago",
            "data": {
                "registrar": "Example Registrar",
                "creation_date": "2026-12-06",
                "expiration_date": "2027-12-06",
                "age_days": 3,
            },
        },
        {
            "id": "ev_4",
            "kind": "brand_search",
            "source": "google-custom-search",
            "status": "available" if brand_search_ok else "unavailable",
            "url": None,
            "fed_to_model": brand_search_ok,
            "summary": "Top domains for USPS"
            if brand_search_ok
            else "Skipped: no Google key configured",
            "data": {"brand": "USPS", "top_domains": ["usps.com"]} if brand_search_ok else None,
        },
    ]
    if hostile:
        items[0]["summary"] = f"{XSS} {SCRIPT}"
        items[1]["data"]["final_url"] = "javascript:alert(1)"
    return items


def trace(partial: bool):
    steps = [
        ("extract_urls_brands", "llm", "completed", None, "1 URL, 1 brand", ["ev_1"]),
        (
            "redirect_chain",
            "requests.head",
            "completed",
            0,
            "2 hops; final host example-track.top",
            ["ev_2"],
        ),
        ("domain_info", "python-whois", "completed", 0, "registered 3 days ago", ["ev_3"]),
        (
            "brand_search",
            "google-custom-search",
            "skipped" if partial else "completed",
            None,
            "Skipped: no Google key configured" if partial else "top domain usps.com",
            ["ev_4"],
        ),
        ("final_decision", "llm", "completed", None, "decision made", []),
        ("user_explanation", "llm", "completed", None, "explanation written", []),
    ]
    return [
        {
            "id": f"st_{index}",
            "name": name,
            "source": source,
            "status": status,
            "url_index": url_index,
            "summary": summary,
            "latency_ms": 100 * index,
            "evidence_ids": ids,
        }
        for index, (name, source, status, url_index, summary, ids) in enumerate(steps, start=1)
    ]


def analysis(job: dict, status: str, **extra):
    base = {
        "schema_version": "1.0",
        "analysis_id": job["id"],
        "engine_id": "smishx-agent",
        "engine_version": "1.0.0+1261e6a0b2c3",
        "model": job["model"],
        "status": status,
        "current_step": None,
        "queue_position": None,
        "poll_after_ms": 500,
        "created_at": NOW,
        "updated_at": NOW,
        "expires_at": EXPIRES,
        "latency_ms": None,
        "decision": None,
        "explanation": None,
        "advice": None,
        "evidence": [],
        "execution_trace": [],
        "warnings": [],
        "provenance": None,
        "error": None,
    }
    return {**base, **extra}


def provenance(model: str):
    return {
        "source": "live",
        "model": model,
        "provider": "google-ai-studio",
        "endpoint_host": "generativelanguage.googleapis.com",
        "code_commit": "1261e6a0b2c3",
        "run_at": NOW,
        "comparable_to_paper": False,
        "params": {"max_urls": 3, "has_google_key": False},
        "deviations": [
            f"LLM is '{model}', not GPT-4o.",
            "Screenshots via Jina Reader, not Puppeteer.",
        ],
        "llm_calls": 5,
        "llm_errors": [],
    }


def finished(job: dict, scenario: str):
    hostile = scenario == "xss"
    partial = scenario in {"partial", "xss"}
    decision = {
        "label": "phishing_or_spam",
        "is_malicious": True,
        "taxonomy_version": "smishx-binary-v1",
        "scores": None,
        "brand_impersonated": "USPS",
        "urls": ["https://dik.si/postal"],
    }
    explanation = {
        "message": "This SMS message is likely a phishing attempt. Do not click on the link.",
        "brief_reason": "Shortened link leads to a 3-day-old domain unrelated to USPS.",
        "detailed_report": "Rationales: the link redirects to a newly registered domain. " * 4,
        "evidence_ids": ["ev_2", "ev_3"],
        "method": "smishx-llm-agent",
    }
    advice = {"items": ["Do not respond to this message or access the link."]}
    warnings = ["Brand search skipped: no Google key configured."] if partial else []
    if scenario == "xss":
        decision["brand_impersonated"] = f"{XSS}USPS"
        decision["urls"] = ["javascript:alert(1)", "https://dik.si/postal"]
        explanation["message"] = f"{XSS} Verdict ahead. {SCRIPT} [click](javascript:alert(1))"
        explanation["brief_reason"] = SCRIPT
        explanation["detailed_report"] = f"{XSS}\n{SCRIPT}"
        advice["items"] = [f"{XSS} do not click"]
        warnings.append(SCRIPT)
    if scenario == "no_explanation":
        explanation["message"] = None
        partial = True
    return analysis(
        job,
        "partial" if partial else "completed",
        latency_ms=18432,
        decision=decision,
        explanation=explanation,
        advice=advice,
        evidence=evidence(not partial, hostile),
        execution_trace=trace(partial),
        warnings=warnings,
        provenance=provenance(job["model"]),
    )


def create_mock_app() -> FastAPI:
    app = FastAPI()
    jobs: dict[str, dict] = {}
    calls: list[dict] = []
    state = {"mode": "online", "timeout_sleep": 4.0}
    app.state.calls, app.state.jobs, app.state.config = calls, jobs, state

    def record(request: Request, body: dict | None = None):
        calls.append(
            {
                "method": request.method,
                "path": request.url.path,
                "authorization": request.headers.get("authorization"),
                "client_id": request.headers.get("x-client-id"),
                "idempotency_key": request.headers.get("idempotency-key"),
                "request_id": request.headers.get("x-request-id"),
                "body": body,
            }
        )

    def denied(request: Request):
        if state["mode"] == "offline":
            return JSONResponse(
                error_body("ENGINE_NOT_READY", "Engine not ready", 30),
                503,
                headers={"Retry-After": "30"},
            )
        if request.headers.get("authorization") != f"Bearer {TOKEN}":
            return JSONResponse(error_body("UNAUTHORIZED", "Unauthorized"), 401)
        return None

    @app.post("/__admin/mode/{mode}")
    async def set_mode(mode: str):
        state["mode"] = mode
        return {"mode": mode}

    @app.get("/__admin/calls")
    async def get_calls():
        return calls

    @app.get("/v1/health")
    async def health(request: Request):
        record(request)
        if state["mode"] == "offline":
            return JSONResponse({"status": "down"}, 503)
        return {"status": "ok"}

    @app.get("/v1/engine")
    async def engine(request: Request):
        record(request)
        return denied(request) or ENGINE

    @app.get("/v1/models")
    async def models(request: Request):
        record(request)
        return denied(request) or {
            "schema_version": "1.0",
            "default_model": "gemini-3.5-flash",
            "models": MODELS,
        }

    @app.post("/v1/analyses")
    async def create(request: Request):
        body = await request.json()
        record(request, body)
        if (blocked := denied(request)) is not None:
            return blocked
        if not request.headers.get("x-client-id"):
            return JSONResponse(error_body("INVALID_INPUT", "Missing client id"), 422)
        text = body.get("text", "")
        scenario = (SCENARIO.search(text) or [None, "completed"])[1]
        model = body.get("model") or "gemini-3.5-flash"
        failing = {
            "http_401": (401, error_body("UNAUTHORIZED", "Unauthorized")),
            "http_409": (
                409,
                error_body("MODEL_NOT_READY", "Model not ready", 120, "Quota used up."),
            ),
            "http_413": (413, error_body("PAYLOAD_TOO_LARGE", "Too large")),
            "http_422": (422, error_body("INVALID_INPUT", "Invalid")),
            "http_422_model": (422, error_body("UNKNOWN_MODEL", "Unknown model")),
            "http_429": (429, error_body("RATE_LIMITED", "Too many requests", 30)),
            "http_429_daily": (
                429,
                error_body("DAILY_LIMIT_REACHED", "Daily limit", 3600, "Free quota used."),
            ),
            "http_503_queue": (503, error_body("QUEUE_FULL", "Queue full", 20)),
            "http_503_engine": (503, error_body("ENGINE_NOT_READY", "Engine not ready", 45)),
            "http_504": (504, error_body("INTERNAL", "Gateway timeout")),
            "http_500": (500, {"oops": True}),
        }
        if model == "groq-gpt-oss-20b":
            return JSONResponse(
                error_body("MODEL_NOT_READY", "Model not ready", 600, "Quota used up."),
                409,
                headers={"Retry-After": "600"},
            )
        if scenario in failing:
            status, payload = failing[scenario]
            retry = (payload.get("error") or {}).get("retry_after_s")
            return JSONResponse(
                payload, status, headers={"Retry-After": str(retry)} if retry else None
            )
        if scenario == "timeout":
            await asyncio.sleep(state["timeout_sleep"])
        if scenario == "bad_shape":
            return JSONResponse({"unexpected": True}, 202)
        job_id = "an_" + secrets.token_urlsafe(16)
        jobs[job_id] = {
            "id": job_id,
            "scenario": scenario,
            "model": model,
            "owner": request.headers["x-client-id"],
            "polls": 0,
            "cancelled": False,
        }
        queue = 3 if scenario in {"slow", "hold_pending"} else 1
        return JSONResponse(
            {
                "schema_version": "1.0",
                "analysis_id": job_id,
                "status": "pending",
                "model": model,
                "queue_position": queue,
                "poll_after_ms": 500,
                "created_at": NOW,
                "expires_at": EXPIRES,
            },
            202,
            headers={"Location": f"/v1/analyses/{job_id}"},
        )

    def find(request: Request, analysis_id: str):
        job = jobs.get(analysis_id)
        if job is None or job["owner"] != request.headers.get("x-client-id"):
            return None
        return job

    @app.get("/v1/analyses/{analysis_id}")
    async def get_analysis(request: Request, analysis_id: str):
        record(request)
        if (blocked := denied(request)) is not None:
            return blocked
        job = find(request, analysis_id)
        if job is None:
            return JSONResponse(error_body("NOT_FOUND", "Not found"), 404)
        job["polls"] += 1
        polls, scenario = job["polls"], job["scenario"]
        if job["cancelled"]:
            return analysis(
                job, "error", error={"code": "CANCELLED", "message": "Cancelled by the user"}
            )
        if scenario == "hold_pending":
            return analysis(job, "pending", queue_position=3)
        if scenario == "hold_running":
            return analysis(
                job,
                "running",
                current_step="page_text",
                evidence=evidence(False)[:2],
                execution_trace=trace(False)[:2],
            )
        if scenario == "get_expired" and polls >= 2:
            return JSONResponse(error_body("NOT_FOUND", "Not found"), 404)
        if scenario == "get_503" and polls >= 2:
            return JSONResponse(error_body("ENGINE_NOT_READY", "Engine not ready", 15), 503)
        if scenario == "bad_job":
            return JSONResponse({"status": "completed", "analysis_id": job["id"]})
        if polls == 1 and scenario in {
            "slow",
            "completed",
            "partial",
            "xss",
            "no_explanation",
            "error_quota",
            "get_expired",
            "get_503",
            "bad_job",
        }:
            return analysis(job, "pending", queue_position=2 if scenario == "slow" else 1)
        if polls == 2:
            return analysis(
                job,
                "running",
                current_step="redirect_chain",
                evidence=evidence(False)[:1],
                execution_trace=trace(False)[:1],
            )
        if polls == 3 and scenario == "slow":
            return analysis(
                job,
                "running",
                current_step="brand_search",
                evidence=evidence(False)[:3],
                execution_trace=trace(False)[:3],
            )
        if scenario == "error_quota":
            return analysis(
                job,
                "error",
                latency_ms=4200,
                evidence=evidence(False)[:3],
                execution_trace=trace(False)[:3],
                error={
                    "code": "LLM_QUOTA_EXCEEDED",
                    "message": "The LLM provider quota was exceeded.",
                },
                provenance=provenance(job["model"]),
                warnings=["Decision step failed."],
            )
        return finished(job, scenario)

    @app.delete("/v1/analyses/{analysis_id}")
    async def delete_analysis(request: Request, analysis_id: str):
        record(request)
        if (blocked := denied(request)) is not None:
            return blocked
        job = find(request, analysis_id)
        if job is None:
            return JSONResponse(error_body("NOT_FOUND", "Not found"), 404)
        job["cancelled"] = True
        return JSONResponse(
            {"schema_version": "1.0", "analysis_id": job["id"], "status": "running"}, 202
        )

    return app


app = create_mock_app()
