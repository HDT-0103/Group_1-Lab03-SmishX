# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

ViGuard Intelligence is one website over two independent SMS-analysis research projects: **ViGuard ML** (`viguard-ml`, Vietnamese SMS classification) and **Lab03 SmishX** (`smishx-agent`, LLM-agent smishing detection). React + TypeScript + Vite frontend, Python 3.12 + FastAPI backend. Docs, UI text and checkpoint records are mostly in Vietnamese.

## Commands

Backend, from the repo root (call the venv executables directly; no activation needed):

```powershell
py -3.12 -m venv backend/.venv
.\backend\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
.\backend\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000 --no-access-log

.\backend\.venv\Scripts\python.exe -m pytest -q backend
.\backend\.venv\Scripts\python.exe -m pytest -q backend/tests/test_api.py -k health   # single test
.\backend\.venv\Scripts\ruff.exe check backend
.\backend\.venv\Scripts\ruff.exe format --check backend
.\backend\.venv\Scripts\python.exe backend/scripts/export_openapi.py --check
```

Frontend, from `frontend/` (Node ≥ 22.12):

```powershell
npm.cmd ci
npm.cmd run dev              # http://127.0.0.1:5173, proxies /api to :8000
npm.cmd run lint
npm.cmd run typecheck
npm.cmd run build
npm.cmd run browser:install  # Chromium into node_modules/.cache
npm.cmd run test:browser
npm.cmd run test:browser -- tests/research.spec.ts -g "title" --output=test-results/focused
```

- Playwright starts (or reuses) the backend, dev server and preview server itself. It needs `backend/.venv` and a prior `npm.cmd run build`. Use a separate `--output` for focused runs so other suites' evidence is not overwritten.
- `production-tests/` runs under `playwright.production.config.ts` against a running production container (`PRODUCTION_BASE_URL`, default `http://127.0.0.1:10000`); see `docs/DEPLOYMENT.md`.
- CI (`.github/workflows/checks.yml`) also fails if regenerating `schema.d.ts` produces a diff.

### Changing the API contract

Pydantic models (`backend/app/contracts.py`, `research_contracts.py`) are the source. After changing them, run `export_openapi.py` without `--check` (updates `backend/openapi.json`), then `npm.cmd run api:generate` (updates `frontend/src/lib/api/schema.d.ts`). Do not hand-edit either output. `frontend/src/lib/api/client.ts` and the feature `model.ts` files also validate response shapes at runtime, so check them too.

### Dependencies

Python versions are pinned in two files: `backend/requirements.txt` (dev) and `requirements-runtime.txt` (the subset installed in Docker with `--no-deps`, so it must list every transitive dependency).

## Architecture

Request path: React → same-origin `/api/v1` → `main.py` (`create_app`) → `AnalysisService` → `EngineRegistry` → one adapter per engine.

- **Both engine adapters are not ready by default** (`engines.py`) and return `503 MODEL_NOT_READY`. Health 200 says nothing about model readiness. One Owner-approved exception: `smishx-agent` is served by `SmishXWorkerEngine` (`smishx_worker.py`) only when `SMISHX_WORKER_URL`/`SMISHX_RECORDED_RUNS_PATH` is set, forwarding to the separate SmishX worker or replaying reviewed recorded runs (see `docs/ML_INTEGRATION.md#p6b--smishx-worker-adapter`). Results carry `provenance`; never present them as comparable to the paper. ViGuard ML stays not-ready: an env var or dropped-in file must not make it ready.
- Compare runs both engines independently and keeps separate results or errors. Their taxonomies are never merged, mapped or ensembled. A 503 from `/compare` carries a `CompareResponse` body, not an `ErrorResponse`.
- `create_app(settings, registry)` accepts injected settings and engines, which is how tests substitute test-only engines.
- Errors are raised as `ServiceError` with fixed codes. Request input and exception messages are never echoed or logged, since they may contain SMS text or secrets.
- Settings come from process environment only (`config.py`); `.env` files are not loaded.
- In production one container serves both API and built frontend. `frontend.py` lists SPA document routes explicitly (`DOCUMENT_ROUTES`), so **a new page in `app/App.tsx` must be added there too** or direct loads return 404. Production also disables Swagger, requires an empty CORS allowlist, and applies a strict CSP.
- Research pages read `RESEARCH_ARTIFACT_PATH/{viguard|lab03}/research.json` through a bounded, allowlisted, strictly validated loader (`research.py`). No release is published, so pages show pending. Validate one with `backend/scripts/validate_research.py --root <dir> --project <id>`.

Frontend code is organised by feature under `src/features/{scanner,investigation,research}`, with shared primitives and tokens under `src/components` and `src/styles`.

- Scanner → Investigation handoff lives only in module memory (`features/investigation/context.ts`): URL/history carry a nonce, it expires after 15 minutes and is lost on reload. SMS text and results must never go to browser storage or URLs, and Investigation never re-runs analysis or fetches suspicious URLs.
- Investigation, Research, the evidence graph and ECharts are lazy-loaded; keep them out of the Home bundle.
- `/__motion` is a dev-only playground and must stay out of production builds.

## Project rules

`AGENTS.md` holds the full workflow; `docs/STATUS.md` records current state and blockers, and `docs/MASTER_PLAN.md` is the scope source of truth. Older entries in these docs can be superseded by newer ones, and the workspace paths they quote may be outdated.

- Never fabricate predictions, scores, metrics, evidence, research results or agent progress. Without a model or artifact, show not-ready or empty states. Illustrative fixtures stay in tests and are labelled TEST ONLY.
- No model training in this repo, no unrequested stack or dependency additions (including GSAP, Lenis, Iconify, WebGL), and no moving to a new phase without being asked.
- Palette A (Tidal Observatory) and the Signal Field hero are decided. Keep reduced-motion and keyboard support.
- Do not commit, push or deploy without permission. Do not mark anything ACCEPTED; that is the Technical Lead's call, and design and academic gates are separate.
- Keep secrets, private SMS, unlicensed reference material and model files out of Git.

<!-- gitnexus:start -->
# GitNexus — Code Intelligence

This project is indexed by GitNexus as **web-application-Vigurad** (2 symbols, 1 relationships, 0 execution flows).

> Index stale? Run `node .gitnexus/run.cjs analyze --index-only` from the project root — it auto-selects an available runner. No `.gitnexus/run.cjs` yet? Bootstrap with `npx`, `bunx`, or `pnpm dlx` — e.g. `bunx gitnexus@latest analyze` (npm 11 npx crash; #1939).

## Always Do

- **MUST run impact before editing.** Use `impact({target: "symbolName", direction: "upstream"})` or `node .gitnexus/run.cjs impact "symbolName" --direction upstream --repo .`; report callers, processes, and risk. Never substitute grep for graph analysis.
- **MUST analyze graph changes before committing.** Use `detect_changes({scope: "all"})` (MCP) or `node .gitnexus/run.cjs detect-changes --scope all --repo .` (CLI fallback). `partial: true` or `truncated: true` is not a clean check — a zero means unseen, not unaffected; re-run it. For regression review: `detect_changes({scope: "compare", base_ref: "main"})` or `node .gitnexus/run.cjs detect-changes --scope compare --base-ref "main" --repo .`.
- MUST warn on HIGH/CRITICAL `risk` pre-edit; never use `riskSharedAxes` to waive a HIGH/CRITICAL `risk` warning. Compare File/symbol: MCP File omits axes; Graph-RAG expands File.
- **MUST treat `risk: UNKNOWN` as unresolved, not as low.** An empty caller set is not evidence the symbol is unused — it can also mean the callers are not resolvable by the index (plain-object property access, dynamic dispatch, cross-language calls). `impact` pairs `UNKNOWN` with a `riskNote` saying so. Confirm with a text search before treating the symbol as safe to change or delete; do not proceed on the strength of a zero.
- **MUST use `query({search_query: "concept"})` for concepts/flows, `context({name: "symbolName"})` for a named symbol, or `impact` for blast radius, on read-only callers, dependencies, imports, or execution flow.** Graph first; text search only for empty/`UNKNOWN`/literals.
- For security review, `explain({target: "fileOrSymbol"})` lists taint findings (source→sink flows; needs `analyze --pdg`).

## Never Do

- NEVER edit a function, class, or method before MCP/CLI impact analysis.
- NEVER ignore HIGH or CRITICAL risk warnings from impact analysis, and never read `UNKNOWN` as an all-clear — it means the walk could not answer, which is the one verdict that requires confirming by other means.
- NEVER rename symbols with find-and-replace — use `rename` which understands the call graph.
- NEVER commit before MCP/CLI graph change analysis.

## Resources

| Resource | Use for |
| --- | --- |
| `gitnexus://repo/web-application-Vigurad/context` | Codebase overview, check index freshness |
| `gitnexus://repo/web-application-Vigurad/clusters` | All functional areas |
| `gitnexus://repo/web-application-Vigurad/processes` | All execution flows |
| `gitnexus://repo/web-application-Vigurad/process/{name}` | Step-by-step execution trace |

## CLI

| Task | Read this skill file |
| --- | --- |
| Understand architecture / "How does X work?" | `.claude/skills/gitnexus-exploring/SKILL.md` |
| Blast radius / "What breaks if I change X?" | `.claude/skills/gitnexus-impact-analysis/SKILL.md` |
| Trace bugs / "Why is X failing?" | `.claude/skills/gitnexus-debugging/SKILL.md` |
| Rename / extract / split / refactor | `.claude/skills/gitnexus-refactoring/SKILL.md` |
| Tools, resources, schema reference | `.claude/skills/gitnexus-guide/SKILL.md` |
| Index, status, clean, wiki CLI commands | `.claude/skills/gitnexus-cli/SKILL.md` |

<!-- gitnexus:end -->
