# Golden JSON examples (synthetic)

Example bodies of the SmishX backend API v1 (contract: [`../api-contract.md`](../api-contract.md)).
The web app can use them as test fixtures.

- All SMS are **synthetic**. The `.test` domains do not exist.
- The files are produced by the real backend code (pipeline + job manager + views) with a fake LLM, HTTP and WHOIS, then checked against the schema by `tests/test_views.py`.
- To make them stable, ids, times and per-step latencies are fixed placeholders, not real measurements. For real latencies see section 9 of the contract.
- To regenerate after an intended change: `UPDATE_GOLDEN=1 pytest tests/test_views.py`. The test fails if a file no longer matches the code.

| File | What it shows |
|---|---|
| `accepted.json` | `202` body of `POST /v1/analyses` |
| `pending.json` | waiting in the queue (`queue_position: 2`) |
| `running.json` | running, `current_step: "final_decision"`; evidence so far, no decision yet |
| `completed.json` | phishing example: all three parts (decision, explanation, advice) plus all evidence |
| `partial_no_brand_search.json` | legitimate example; brand search skipped (no Google key) so `status: "partial"` |
| `error_llm_quota.json` | no decision: `error.code = "LLM_QUOTA_EXCEEDED"` |
| `cancel_accepted.json` | `202` body of `DELETE /v1/analyses/{id}` |
| `errors.json` | one body per error code, with its HTTP status |
| `engine.json` | `GET /v1/engine` |
| `models.json` | `GET /v1/models` (keys of Gemini, OpenRouter and Groq present) |
