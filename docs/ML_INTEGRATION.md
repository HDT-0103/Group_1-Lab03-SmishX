# Engine handoff

[`AnalysisEngine`](../backend/app/engines.py) defines `get_info()`, `is_ready()` and async `analyze(MessageRequest) -> AnalysisResult`. `EngineRegistry` owns stable IDs `viguard-ml` and `smishx-agent`. The application has no pipeline imports or LLM calls. By default both adapters are not-ready and return 503 MODEL_NOT_READY; the one exception is the [SmishX backend adapter](#p6b--smishx-worker-adapter). The web is waiting for Trí's analysis backend.

To enable either engine at the ML integration checkpoint, its research team must provide:

- Trusted pipeline/interface, runtime and exact dependencies, version/integrity/provenance and inference instructions.
- Input limits/preprocessing and verified Unicode examples; preserve training-serving behavior.
- Native taxonomy/version and score semantics; SmishX labels are unknown until confirmed and must not be mapped to ViGuard labels.
- Golden examples, output schema, errors, cancellation/timeout behavior and resource/call budgets.
- SmishX provider/configuration, consent/privacy boundary and safe tools/egress before forwarding SMS or fetching URLs. Credentials remain server-only.
- Evidence/trace summaries filtered by the adapter, only when supplied by real execution. No fabricated explanation, confidence or progress.

ViGuard discovery labels Safe/Advertisement/Scam describe the planned product contract, not a validated artifact mapping. SmishX discovery labels stay empty until the backend adapter is configured. For ViGuard, setting an environment variable or adding a file cannot mark the engine ready; no untrusted model is deserialized.

Research now reads `RESEARCH_ARTIFACT_PATH/{viguard|lab03}/research.json` using the Phase 5 contract below. The overview endpoint projects summary/version/protocol from that same release. Legacy unversioned `overview.json` is no longer imported. The Lab03 aggregate release is bundled (see P6.E); ViGuard has none.

Tests contain clearly named test-only engines and transport fixtures. They are never imported/registered by the production application. No live inference has been verified. Academic scope gate remains **OPEN**.

## P6.B — SmishX worker adapter

**Status: merged to `main` (#1), not ACCEPTED; academic gate stays OPEN. Owner-requested exception to "an env var cannot make an engine ready" for `smishx-agent` only; ViGuard ML is untouched and still not-ready.**

`SmishXWorkerEngine` ([smishx_worker.py](../backend/app/smishx_worker.py)) replaces the not-ready adapter **only** when `SMISHX_WORKER_URL` (+ `SMISHX_WORKER_TOKEN`) or `SMISHX_RECORDED_RUNS_PATH` is set. The worker (repo SmishX-Code, branch `live-worker`) runs the paper pipeline with a non-GPT-4o model, so every result carries `comparable_to_paper=false`.

- **Mapping (no invented data):** worker `verdict.label` → `prediction.label` (null if absent; `scores` always null); evidence `ok/failed/skipped` → `available/error/unavailable`; steps `ok/failed/skipped` → `completed/failed/skipped` (`timeout` only when the worker's own summary says it timed out); step ids `step-N` are positional identifiers, no step is added; worker deviations become `warnings`.
- **Readiness:** `GET /health` with the token, cached `SMISHX_HEALTH_TTL_SECONDS` (default 5 s), refreshed in a background thread after the first probe so an unreachable worker never stalls the event loop. A reachable worker with a wrong token counts as not ready.
- **Errors (no auto retry):** worker down → replay if recorded, else 503 `MODEL_NOT_READY`; timeout → 504; worker 401/5xx/502/malformed → 502 `UPSTREAM_FAILURE`; worker busy → 429; SMS over 1,000 codepoints → 422 before any call. The SmishX per-engine timeout is `SMISHX_TIMEOUT_SECONDS` (default 90 s), longer than the global 30 s because real tools run; the frontend waits 100 s for Deep/Compare.
- **Recorded runs:** JSON files from the worker's `--record` mode (`{sms, approved_by_user: true, result}`); invalid, unapproved, failed or label-less files are skipped. Replay needs the SHA-256 of the **exact** message text (no trimming or case folding); only the hash is kept in memory. Live is preferred whenever the worker is up. An unknown message gets 503 `MODEL_NOT_READY` with "no reviewed recorded run for this exact message"; nothing is fabricated. The repository ships no recorded runs and the Scanner has no demo list or expected labels (removed in P6.G); replay stays available for a backend that only provides prepared JSON.
- **Privacy:** live mode sends the SMS to the worker, Jina Reader and the worker's LLM provider, and the worker opens the SMS URLs in its sandbox. The Scanner states this before the user submits; use synthetic or non-sensitive text. The web backend never logs the SMS or the token, never follows worker redirects, and refuses `http://` workers off loopback.
- **Known limits:** the worker allows one analysis at a time (a second request gets 429); free LLM tiers can answer 429 mid-run, which shows as a failed step; the image carries no recorded runs, see [DEPLOYMENT](DEPLOYMENT.md#smishx-on-render-p6b); the worker's English warnings are shown as received; mapped labels are the worker's binary category, not the paper's taxonomy.

Tests: [test_smishx_worker.py](../backend/tests/test_smishx_worker.py) (mock worker is a real local HTTP server, test-only) and `frontend/tests/smishx-worker.spec.ts` (TEST ONLY transport fixtures).

## P7.A — SmishX async backend (contract v1)

**Status: implemented on a branch, not merged, not ACCEPTED; academic gate stays OPEN. Verified only against a TEST-ONLY mock; the real backend (Trí) was not available.**

`SmishXBackendEngine` ([smishx_backend.py](../backend/app/smishx_backend.py)) is selected when `SMISHX_BACKEND_URL` is set and takes precedence over the sync worker (P6.B, kept for compatibility). It speaks the upstream contract `GET /v1/health|engine|models`, `POST /v1/analyses`, `GET|DELETE /v1/analyses/{id}`; see [API_CONTRACT](API_CONTRACT.md#p7a--async-smishx-analyses-additive) for endpoints, mapping and error table. ViGuard ML is untouched and stays not-ready.

- **Readiness:** `/v1/health` (no token) then `/v1/engine` + `/v1/models`; not-ready if any fails, if `ready=false`, or the shape is wrong. Health 200 alone is never "ready".
- **Contract violations are errors, not guesses:** a `completed`/`partial` job without a decision, an `error` job with a decision, an `analysis_id` that differs from the one requested, or wrong types → 502 `UPSTREAM_FAILURE`.
- **Honesty rules in the UI:** `error` job → "no decision" plus the evidence collected so far; `explanation.message = null` → stated, not replaced; explanation shown with a note that it is English (paper prompt); `comparable_to_paper=false` → "không so sánh trực tiếp với paper"; model `data_notice`, benchmark (with the `same_setup_as_served=false` caveat), quota estimate and status are shown from the backend's own data.
- **Tests:** [mock_smishx_backend.py](../backend/tests/mock_smishx_backend.py) (scenario chosen by a `[scenario:name]` marker in the SMS; never imported by `app/`), [test_smishx_backend.py](../backend/tests/test_smishx_backend.py) (in-memory ASGI transport, no network) and `frontend/tests/smishx-async.spec.ts` (real web proxy + mock on ports 8001/8765, dev server 5174).
- **Mock fixtures:** built from the examples in the contract; Trí's golden JSON (`docs/golden/`) does not exist yet. **Replace the builders in `mock_smishx_backend.py` with the golden files when they land.**
- **Decisions:** `analysis_id` accepted tolerantly (`an_` + 6–64 chars; the contract's examples are shorter than its 22-char rule); models with `ready=false` are locked in the picker but still show status, reason, quota; an unknown `error.code` is shown as `INTERNAL`.
- **Open for Trí:** `Retry-After` on 503 `ENGINE_NOT_READY`.

## P6.E — Lab03 benchmark release

**Status: merged to `main` (#4), not ACCEPTED; academic gate stays OPEN. ViGuard is untouched.**

[`backend/research_release/lab03/research.json`](../backend/research_release/lab03/research.json) is generated, not hand-edited. Inputs are the two per-message JSONL files of the group's SmishX runs (not in Git: they contain SMS text; identified by SHA-256 inside the export) and `data/dataset.csv` of SmishX-Code:

```powershell
backend/.venv/Scripts/python.exe backend/scripts/lab03_metrics.py gemma3_12b.jsonl qwen3-vl_8b-instruct.jsonl --dataset <SmishX-Code>/data/dataset.csv --reviewed-by "<name>" --reviewed-at <YYYY-MM-DD> --out backend/research_release/lab03/research.json
```

- Scoring matches `experiments/evaluate.py` (SmishX-Code `04ba7b5`): positive = smishing + spam, bool or "True"/"False" accepted, unreadable verdicts counted and not scored (the export refuses to build if any exist). Unlike `evaluate.py`, duplicate/missing/mismatched rows stop the script.
- The paper (§4.2, Tables 1–2) uses the same binary definition and reports only accuracies; precision, F1 and FPR are ours. Its numbers are copied, never recomputed.
- Error groups are keyword matches on the model's own `brief_reason`, split by the dataset's `if_URL`. They are not verified causes. Examples are row index plus a hand-written description, no SMS text.
- Not recorded in the inputs and published as "chưa cung cấp": run date and evidence collection date. Ollama settings are read from the committed notebook generator, not from run logs.
- Contract change: optional `ResearchEvaluation.evidence`.

## Pre-integration handoff checklist — P7.1 / partial P7.2

Both handoffs are **PENDING**. Website polish does not enable an adapter or authorize Phase 6. Each research owner supplies a reviewed release with version/commit, integrity information, permissions and reproducible instructions:

| Research team | Required deliverables before integration |
|---|---|
| ViGuard | Approved model artifact; the exact preprocessing and feature pipeline used at training time; pinned runtime dependencies; native label mapping/version and score semantics; inference entrypoint and verified input/output examples; evaluation aggregates with dataset/split/protocol; model and dataset provenance, licenses and publication permission. The model has not been trained yet. |
| SmishX / Lab03 | Approved implementation/commit and inference entrypoint; pinned runtime dependencies; provider/model/configuration requirements and call budgets without credentials; native label semantics; actual evidence and public execution-event outputs mapped to the existing contracts (see Phase 4 limits); golden inference examples; paper versus group evaluation artifacts with protocol, provenance and publication permission. Approved integration and research artifacts are unavailable. |

Evaluation exports use the existing Phase 5 schema below. Golden examples must be synthetic or explicitly cleared for use; do not include private SMS. Model files remain outside Git, provider secrets stay server-only, and public aggregate exports require owner review. Missing deliverables remain not-ready; academic approval and Design Quality approval are separate gates.

## Phase 4 — Investigation contract limits

Investigation now consumes the validated `AnalysisResult` already received by Scanner. It issues no new analysis or URL fetch. `EvidenceItem` remains flat (`id`, `kind`, `source`, `status`, nullable `summary`); graph edges mean only membership in this response. `available` is not independent verification. Unknown kinds and inert source strings are preserved; duplicate IDs remain separate items and ambiguous trace references are not joined.

`ExecutionStep[]` supports public name/source/status/summary, nullable latency and evidence IDs. Display order is response array order, not a timestamped chronology. Before real integration, research teams must confirm stable unique IDs/reference rules, source provenance and collection/version metadata, verification semantics if available, safe public summaries, event ordering/timestamps and latency semantics. Semantic relationships or tool-specific events need an explicit approved contract extension backed by real outputs. Do not supply private reasoning/chain-of-thought. No such schema extension, provider call, event stream or research integration was added in Phase 4.

## Phase 5 — Research artifact handoff

One UTF-8 JSON aggregate export per project: `<release-root>/viguard/research.json` and `<release-root>/lab03/research.json`, maximum 1 MiB each. There is no arbitrary file/download endpoint, CSV import, dataset hosting or external source fetching. Export aggregates from the research repository; do not move training code, raw SMS, credentials or models into the web repository.

Authoritative schema: [research_contracts.py](../backend/app/research_contracts.py), also embedded in [OpenAPI](../backend/openapi.json). Schema export and validation from repository root:

```powershell
backend/.venv/Scripts/python.exe backend/scripts/validate_research.py --schema
backend/.venv/Scripts/python.exe backend/scripts/validate_research.py --root <approved-release-root> --project viguard
backend/.venv/Scripts/python.exe backend/scripts/validate_research.py --root <approved-release-root> --project lab03
backend/.venv/Scripts/python.exe backend/scripts/export_openapi.py --check
```

| Fields | Handoff requirements |
|---|---|
| `schema_version`, `artifact_version`, `project_id`, `summary`, `protocol`, `source_ids` | Schema `1.0`; independent project/version; truthful public summary and scope. IDs use letters, digits, `_`, `.`, `-`. |
| `release` | `permission: "public_aggregate"`, `reviewed_by`, ISO calendar `reviewed_at`. Publisher attestation only; not academic approval or independent verification. |
| `citations` | Unique `id`, attributable `title`, inspectable HTTPS `url`, exact `locator` such as section/table/export commit. All `source_ids` must resolve. Never invent a citation. |
| `sections`, `datasets`, `models` | Sections use fixed keys (overview/methodology/features/threat_model/reproduction/contribution/limitations/reproducibility), public paragraphs, sources, optional name/value configuration. Dataset/model IDs, versions and `origin: paper|group`; dataset availability, optional size/annotation/quality/duplicates; model description/native labels. |
| `distributions` | Class or feature histogram: dataset ID, population description, sample size, labeled count bins and sources. Totals must match the declared population. |
| `evaluations` | Origin, dataset ID, split, sample size, protocol, sources; metric definitions (`id`, `name`, `definition`, `unit`, `averaging`, optional per-class label) and model rows referencing those metrics. Units: fraction/percent/count/ms. Missing scores remain absent, never inferred as zero. |
| `confusion_matrix`, `error_analysis` | Matrix rows actual/columns predicted, explicit label order, square nonnegative integer counts, matching model labels and sample total. Aggregate error summaries reference an evaluation/model and sources; no raw examples. |

Paper and group models/results stay separate. Original-paper evaluations require paper-origin dataset/model metadata; group reproduction may evaluate on a paper dataset with its own group model and explicit protocol. No cross-project performance join or label mapping is performed. Unknown data stays null/omitted; available sections can be delivered without numerical results. Reproduction configuration should name actual dependencies, hyperparameters/seeds, preprocessing, split and commands; record differences and limitations in sourced sections.

The research owner reviews publication permission, provenance, safe free text, dataset approval and evaluation comparability before placing exports in an operator-controlled release root. Validation checks structure, references and aggregate consistency; it cannot establish scientific truth, permission or detect every private detail in prose. Review, validate, then publish the release atomically under a directory writable only by the operator and set `RESEARCH_ARTIFACT_PATH`; no release was published in Phase 5. Fixed filenames/allowlisted projects, bounded reads, regular-file/containment/symlink checks and sanitized errors protect the loader. Missing files return not-ready; invalid files return ARTIFACT_INVALID without contents/paths. CLI exits nonzero for either missing or invalid exports.

Only `backend/tests/fixtures/research-viguard.json` and Playwright transport fixtures contain illustrative results, clearly TEST ONLY. They are not production templates, publications or approved research data. Current canonical workspace has no `docs/references/` or approved research exports; exact paper claims, ViGuard dataset/EDA approval and SmishX reproduction/new-dataset results remain pending handoff.
