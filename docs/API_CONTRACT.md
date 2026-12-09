# API v1

Authoritative machine contract: [`backend/openapi.json`](../backend/openapi.json), served at `/openapi.json`; Swagger at `/docs`. Pydantic source: [`contracts.py`](../backend/app/contracts.py). Regenerate from root with `backend/.venv/Scripts/python.exe backend/scripts/export_openapi.py`, then from `frontend/` run `npm.cmd run api:generate`. `--check` on the Python command detects schema drift; generated TypeScript is checked by regeneration/diff in CI.

| Method / `/api/v1` path | Behavior |
|---|---|
| GET `/health` | 200 `{status: "ok", api_version: "v1"}`; independent of engine readiness |
| GET `/engines` | 200 `{engines: EngineInfo[]}`; native labels, capabilities, null version/taxonomy until handoff |
| POST `/analyze` | `{text, engine_id, options?: {include_explanation?: boolean}}`; 200 AnalysisResult; 503 MODEL_NOT_READY while the engine has no backend |
| POST `/compare` | `{text, options?}`; fixed pair of engines; 200 completed/partial if any success, 503 with both independent errors if neither succeeds |
| GET `/research/projects` | Independent `viguard` and `lab03` project metadata; no claimed research results |
| GET `/research/{project_id}/overview` | Summary/version/protocol projected from the validated research release; missing release gives 200 `status: "not_ready"` and null content; unknown project 404 |
| GET `/research/{project_id}/report` | Phase 5 ResearchReport `{project_id, status, artifact}`; validated ResearchArtifact or 200 not_ready/null; invalid release 503 ARTIFACT_INVALID, unknown project 404 |

All contracts forbid unknown properties. Text is 1–5,000 Unicode codepoints, non-blank, valid Unicode scalar text; whitespace/accents/combining sequences are preserved. This is an application envelope pending model-specific handoff, not an assertion of either model's capacity. Body bytes are capped at 65,536 including chunked bodies. `options` defaults to explanation enabled.

Errors use `{error: {code, message}, engine_id: string | null}`. Codes/statuses: INVALID_REQUEST 422; ENGINE_NOT_FOUND/NOT_FOUND 404; REQUEST_TOO_LARGE 413; RATE_LIMITED 429 (`Retry-After: 1`); MODEL_NOT_READY 503; UPSTREAM_TIMEOUT 504; UPSTREAM_FAILURE 502; ARTIFACT_INVALID 503; INTERNAL_ERROR 500. Validation errors never echo request input. Compare's 503 is a **CompareResponse**, with `status: "error"` and an error for each engine. Both failed means 503 even if a per-engine code is timeout or capacity. No auto retry.

**P6.B additive changes (minimal, backward compatible):** `EngineInfo.mode` also accepts `"recorded"` (`ready=true`, live agent offline, replay only); `AnalysisResult.provenance` is optional/`null` by default and, for SmishX, `{source: "live"|"recorded", model, endpoint_host, code_commit, run_at, comparable_to_paper}`. `ServiceError` may carry a fixed message (e.g. no reviewed recorded run for this exact message, still `MODEL_NOT_READY` 503). SmishX discovery then reports native labels `legitimate`/`phishing_or_spam` (taxonomy `smishx-worker/binary-category-v1`) and `max_text_codepoints: 1000`. No new endpoint or error code.

AnalysisResult keeps native label/taxonomy; scores may be null, and are model scores unless calibration is established by the handoff. EvidenceItem and ExecutionStep expose only source-attributed, filtered summaries, statuses, actual timings and evidence IDs. No raw tool output, synthetic steps or generated confidence is inserted by the service. Missing values remain null/empty. Compare never ensembles or maps taxonomies.

No raw SMS storage/logging; responses are no-store. GET health/discovery needs no SMS. Cancellation aborts the browser request; it is not a guarantee that future external providers stop billing. Service tasks release capacity when cancelled or timed out. Blocking model calls must be isolated during real integration to honor deadlines.

Phase 5 adds [research schemas](../backend/app/research_contracts.py) for public sections, dataset/model metadata, count distributions, evaluation metrics/matrices, aggregate errors and reproducibility configuration. The file is `research.json`; the legacy `overview.json` export is not imported. See [handoff](ML_INTEGRATION.md) for filenames, permissions and validation commands. No raw dataset download, remote fetching, new inference contract or streaming was introduced. Availability never implies verification/academic approval; paper and group provenance are explicit.

## Hợp đồng backend SmishX

Mô tả những gì `backend/app/smishx_worker.py` đang đọc; file đó là nguồn chuẩn. Đây không phải API công khai của web.

**Gọi đi:** `GET /health` và `POST /analyze` với body `{"text": "..."}` (tối đa 1.000 codepoint), header `Authorization: Bearer <SMISHX_WORKER_TOKEN>`. Health được coi là sẵn sàng khi trả 200 với `status: "ok"` và có trường `model` (`code_commit` tùy chọn). Không theo redirect; body phản hồi tối đa 512 KiB.

**Phản hồi 200** (trường thừa bị bỏ qua, trường được đọc phải đúng kiểu):

| Trường | Nội dung |
|---|---|
| `status` | `ok` \| `degraded` \| `failed` |
| `verdict` | `label`: `legitimate` \| `phishing_or_spam` \| null; `explanation`, `user_explanation`, `advice`: string hoặc null |
| `steps[]` | `name`, `source`, `status` (`ok`\|`failed`\|`skipped`), `summary`, `latency_ms`, `evidence_ids[]`; web giữ đúng thứ tự mảng |
| `evidence[]` | `id`, `kind`, `source`, `status` (`ok`\|`failed`\|`skipped`), `summary` |
| `metadata` | `run_id`, `model`, `endpoint_host`, `code_commit`, `timestamp_utc`, `total_latency_ms`, `deviations[]`, `comparable_to_paper` |

**Mã lỗi:** 429 → `RATE_LIMITED`; 413/422 → `INVALID_REQUEST`; 504 hoặc quá thời gian → `UPSTREAM_TIMEOUT`; mọi mã khác ngoài 200 và body sai kiểu → `UPSTREAM_FAILURE`.

**Chỉ phục vụ JSON sẵn:** mỗi file là `{"sms": "...", "approved_by_user": true, "result": <phản hồi trên>}` trong thư mục `SMISHX_RECORDED_RUNS_PATH`. Phát lại khi tin khớp chính xác từng ký tự; file `failed`, không có nhãn hoặc chưa duyệt bị bỏ qua.

## P7.A — Async SmishX analyses (additive)

Source of the upstream side: "Hợp đồng API SmishX backend v1 (async)" (`api-contract.md`, v1.0). The web is a thin proxy: it never runs tools or an LLM, never invents a label, and keeps `/analyze`, `/compare` and ViGuard unchanged. Everything below is **additive**; no existing field, status or code changed meaning.

| Method / `/api/v1` path | Behavior |
|---|---|
| POST `/analyses` | `{engine_id: "smishx-agent", text (1–1,000 codepoints), model?}` → **202** `AsyncAnalysisCreated {analysis_id, engine_id, status: "pending", model, queue_position, poll_after_ms, created_at, expires_at}`. Any other engine → 422 `INVALID_REQUEST`. |
| GET `/analyses/{id}` | **200** `AsyncAnalysis` (below). Malformed id or unknown/expired id → 404 `NOT_FOUND`. One upstream call per request; the web never long-polls (the browser polls every `poll_after_ms`). |
| DELETE `/analyses/{id}` | **202** `{analysis_id, status}` (status at the time of the request; best effort upstream). |
| GET `/engines` | unchanged, plus for async engines: `capabilities` contains `"async_analyses"`, and optional `default_model`, `models[]` (`model_id, display_name, provider, kind, capabilities, ready, status, reason, quota, benchmark, data_notice`), `limits {daily_jobs_limit, daily_jobs_remaining, resets_at}`. Built from upstream `/v1/engine` + `/v1/models`, cached `SMISHX_HEALTH_TTL_SECONDS`. ViGuard and the sync worker leave these `null`. |

`AsyncAnalysis`: `analysis_id, engine_id, engine_version, model, status (pending|running|completed|partial|error), current_step, queue_position, poll_after_ms (clamped 500–30,000), created_at, updated_at, expires_at, latency_ms, prediction, explanation, evidence[], execution_trace[], warnings[], provenance, error {code, message}`. For `completed`/`partial` the shapes are those of `AnalysisResult`; for `error` there is **no** prediction/explanation (the web never fills one). While `pending`/`running` only `queue_position` / `current_step` (and partial evidence/trace) are present.

**Mapping (backend contract §7):** `decision.{label, taxonomy_version, scores=null}` → `prediction`; `explanation.message` → `explanation.summary` (empty string when the upstream explanation step failed; no replacement sentence); `advice.items` → `explanation.advice`; `evidence[]`, `execution_trace[]`, `provenance`, `warnings`, `error` one-to-one.

**Additive fields on existing models (all optional, `null` when absent):** `Prediction.brand_impersonated`, `Prediction.urls`; `Explanation.brief_reason`, `.detailed_report`, `.evidence_ids`; `EvidenceItem.url`, `.fed_to_model`, `.data` (JSON object, depth ≤ 4, ≤ 30 keys, strings ≤ 600); `Provenance.provider`, `.deviations`; `EngineInfo.default_model/models/limits`; `ErrorDetail.retry_after_s` (key omitted from the JSON unless the upstream gave one; also sent as `Retry-After`). New `ErrorCode`s: `UPSTREAM_AUTH`, `MODEL_UNAVAILABLE`, `UNKNOWN_MODEL`, `DAILY_LIMIT_REACHED`, `QUEUE_FULL`.

**Upstream error → web error (fixed messages; upstream text is never forwarded):**

| Upstream | Web |
|---|---|
| 401 | 502 `UPSTREAM_AUTH` |
| 404 | 404 `NOT_FOUND` |
| 409 `MODEL_NOT_READY` | 409 `MODEL_UNAVAILABLE` (+ `retry_after_s`) |
| 413 | 413 `REQUEST_TOO_LARGE` |
| 422 `UNKNOWN_MODEL` / other | 422 `UNKNOWN_MODEL` / `INVALID_REQUEST` |
| 429 `DAILY_LIMIT_REACHED` / `RATE_LIMITED` | 429 `DAILY_LIMIT_REACHED` / `RATE_LIMITED` (+ `retry_after_s`) |
| 503 `QUEUE_FULL` | 503 `QUEUE_FULL` (+ `retry_after_s`) |
| 503 other, connection refused, connect timeout | 503 `MODEL_NOT_READY` ("backend not reachable") |
| 504, read timeout | 504 `UPSTREAM_TIMEOUT` |
| anything else, malformed or contract-violating body (e.g. `completed` without decision) | 502 `UPSTREAM_FAILURE` |

**Identity and privacy (P7.A-ADDENDUM §1, session-based).** `X-Client-Id = HMAC-SHA256(key = SMISHX_CLIENT_ID_SALT, msg = identity)` as 64 hex characters, sent on POST, GET and DELETE. `identity` is, in order: `sid:<cookie>` — a random 256-bit session id the web issues on a browser's first `POST /analyses` in the cookie `sx_sid` (`HttpOnly`, `SameSite=Strict`, `Path=/api/v1`, 24 h, `Secure` in production); otherwise `ip:<address>`, used **only** when the browser sends no cookie. For GET/DELETE the id remembered at creation (in memory, per `analysis_id`, 2,048 entries) wins, then the cookie, then the IP; so a changing IP or disabled cookies do not break polling of a job the process still remembers, while a cookie-less request for a job the process has forgotten (restart) gets an honest 404. Consequences: users behind one proxy are not merged; the upstream per-client rate limit is per browser session (a client can reset it by dropping the cookie; the upstream global daily cap still applies). Behind a proxy the peer address is the proxy; `TRUSTED_PROXY_HOPS` (default 0 = ignore `X-Forwarded-For`) only affects the IP fallback. Each POST carries a fresh `Idempotency-Key` (32 hex); the web never retries. SMS text, token, salt, IP, session id and client id are not logged or echoed. Every string from the upstream is stripped of control and bidi characters and length-bounded; the browser renders it as plain text (no HTML/markdown, URLs not clickable).

**`analysis_id`.** The web accepts `an_` + 6–64 characters of `[A-Za-z0-9_-]` (tolerant). The upstream contract text says 22 base64url characters, but its own examples (`an_7f3c9e1a2b4d`) are shorter; the examples are the shorter case and the web does not enforce the 22. Malformed ids are never forwarded (404).

**Waiting thresholds.** The Scanner keeps polling (no automatic stop before 25 minutes) and shows a "đang chờ lâu hơn dự kiến" notice after 2 minutes for API models and 20 minutes for local models. A 404 while polling means the result expired (the backend keeps it 1 hour and only for the creating session).

`POST /analyze` for `smishx-agent` while the async backend is configured returns 422 `INVALID_REQUEST` ("use POST /api/v1/analyses"). `/compare` keeps its server-side behavior for the sync worker; with the async backend the Scanner runs Compare client-side (ViGuard via `/analyze`, SmishX via `/analyses`) so each engine appears as soon as it finishes. Taxonomies are never merged.
