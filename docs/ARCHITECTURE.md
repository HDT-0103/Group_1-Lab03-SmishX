# Technical foundation — Phase 2

Canonical workspace: `D:\HCMUS\HK7\ML\web-application-Vigurad`.
Source of truth: [Master Plan](MASTER_PLAN.md), sections 6–9 and 14.

React → same-origin `/api/v1` → FastAPI modular monolith → AnalysisService → EngineRegistry → independent ViGuard ML / SmishX adapters. Vite dev and preview proxy `/api` to `127.0.0.1:8000`. Production hosting must provide the same routing; no deployment was configured here.

- `backend/app/contracts.py`: Pydantic v1 API schemas; Unicode validation without input normalization.
- `main.py`: HTTP boundary, sanitized errors, body limit, explicit optional CORS allowlist, no-store responses.
- `analysis.py`: independent parallel Compare, per-engine timeout, bounded active analyses, cancellation cleanup. No retries, persistence or outbound providers.
- `engines.py`: typed engine protocol/registry and two not-ready adapters. Health reports application health independently of model readiness.
- `research.py` + `research_contracts.py`: allowlisted projects, bounded `research.json` loader and strict aggregate schema/reference validation. `/report` returns the release; `/overview` projects from the same release. Missing/invalid states stay distinct. No arbitrary downloads or raw datasets; see [handoff](ML_INTEGRATION.md).
- `frontend/src/lib/api/`: generated OpenAPI types and Fetch client; deadline/user cancellation, network/API errors, no credentials or automatic retry.
- `/scanner`: Quick/Deep/Compare; RAM-only handoff to lazy Investigation. `/research` and independent `/research/{viguard|lab03}` routes consume project/report endpoints through the same client. Tables remain available independently of charts; modular ECharts/SVG loads only after an explicit chart action, with ResizeObserver/dispose cleanup. Home is preserved.

Environment: Python 3.12 in `backend/.venv`, exact package versions in `backend/requirements.txt`; frontend package/lock now includes React Flow (Phase 4) and ECharts (Phase 5). [API contract](API_CONTRACT.md) and [engine handoff](ML_INTEGRATION.md) define the boundaries. CI checks are configured in `.github/workflows/checks.yml`; a local run does not establish CI acceptance.
