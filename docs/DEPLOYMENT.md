# P7.4a — Render public preview

The Project Owner authorized an initial public deployment on 02/12/2026, superseding the previous local-only decision. This is a public preview without an analysis backend (the web is waiting for Trí's); Design Quality is pending and the academic gate is open. Technical acceptance of this checkpoint requires Technical Lead review.

## Architecture and configuration

One Free Render Web Service builds the root [Dockerfile](../Dockerfile): Node 24.12.0 installs `frontend/package-lock.json` with `npm ci` and builds Vite; a Python 3.12 builder installs the pinned [runtime subset](../backend/requirements-runtime.txt) without dependency resolution and runs `pip check`. The final Python 3.12 image contains only the virtualenv, `backend/app`, compiled frontend and bundled licenses. It runs as UID/GID 10001; application files are root-owned. The reviewed Lab03 aggregate in `backend/research_release` is included. Development tools, source fixtures, models, secrets, datasets and recorded runs are excluded. Dev modules are TypeScript build inputs only; the DEV-only playground is tree-shaken from the output. No source maps are published.

`python -m app.serve` starts the existing app on `0.0.0.0:$PORT` (default 10000), one worker, no access log, no reload/debug/server header, no proxy-header trust or WebSocket support. Render terminates HTTPS and redirects HTTP at its edge. Frontend requests remain same-origin `/api/v1`; the Vite proxy is used only in local development/preview. Local install/start commands in README remain unchanged.

| Setting | Public preview value |
|---|---|
| Runtime / plan / region | Docker / Free / Singapore |
| Dockerfile / context | `./Dockerfile` / repository root |
| Health check | `/api/v1/health` (process health, independent of model readiness) |
| Auto-deploy | Off; deploy reviewed commits manually |
| `APP_ENV` | `production` |
| `FRONTEND_DIST_PATH` | `/app/frontend` |
| `ALLOWED_ORIGINS` | Empty; production rejects a nonempty CORS allowlist |
| `RESEARCH_ARTIFACT_PATH` | `/app/research_release` on Render (set in `render.yaml`): the reviewed Lab03 aggregate export baked into the image; ViGuard has none and stays pending. Unset in the Dockerfile. An already-created service needs the variable added in the dashboard, then a manual deploy |
| Provider/model keys | None in the web service; they belong to the analysis backend |
| `SMISHX_WORKER_URL`, `SMISHX_WORKER_TOKEN` | Unset by default (engine stays not-ready). Optional, server-only: the separately-run SmishX worker; https required off-host, never in the image or Git. See [ML_INTEGRATION](ML_INTEGRATION.md#p6b--smishx-worker-adapter) |
| `SMISHX_BACKEND_URL`, `SMISHX_BACKEND_TOKEN`, `SMISHX_CLIENT_ID_SALT` | Unset by default. Optional, server-only (P7.A): the async SmishX backend. URL = origin (a trailing `/v1` is accepted), https required off loopback; token and salt (16+ chars) are Render secrets, never in Git or the image |
| `SMISHX_BACKEND_TIMEOUT_SECONDS`, `SMISHX_BACKEND_CONNECT_TIMEOUT_SECONDS`, `TRUSTED_PROXY_HOPS` | 10 / 3 / 0 (see below) |
| `SMISHX_RECORDED_RUNS_PATH` | Unset; the image ships no recorded runs |
| `SMISHX_TIMEOUT_SECONDS`, `SMISHX_HEALTH_TTL_SECONDS` | 90 / 5 |

### SmishX async backend (P7.A)

Set all three in the Render dashboard; with them `smishx-agent` is served through `POST/GET/DELETE /api/v1/analyses` (the P6.B worker variables are then ignored).

| Variable | Value |
|---|---|
| `SMISHX_BACKEND_URL` | Backend origin, e.g. `https://<host>`; no credentials/query. `http://` only on loopback |
| `SMISHX_BACKEND_TOKEN` | Bearer token the backend expects (secret) |
| `SMISHX_CLIENT_ID_SALT` | Random secret, 16+ characters; keys the HMAC that makes `X-Client-Id` from the session cookie (changing it re-identifies every user) |
| `SMISHX_BACKEND_TIMEOUT_SECONDS` / `SMISHX_BACKEND_CONNECT_TIMEOUT_SECONDS` | Per upstream call, default 10 / 3. Each browser poll is a short call, so no request approaches Render's limits |
| `SMISHX_HEALTH_TTL_SECONDS` | Cache of the engine/model discovery, default 5 |
| `TRUSTED_PROXY_HOPS` | Default **0**. Only affects the IP fallback (the session cookie is the primary identity, so shared proxy IPs no longer merge users). Keep 0 unless Render's `X-Forwarded-For` behavior is confirmed; see the finding below |

**Render and `X-Forwarded-For` (checked 09/12/2026).** The Render pages fetched (`web-services`, `http-routing`, `llms.txt` index) do not document how Render builds `X-Forwarded-For` or whether a client can prepend entries, and no page of the index covers it. Conclusion: **not confirmed, so the value stays 0.** Risk of leaving 0: users without a session cookie share the proxy address as fallback identity and could collide or get 404 on polls after a restart. Risk of a wrong non-zero value: a client could choose its own fallback identity (low impact: it only changes the rate-limit bucket). Revisit with a real deployment test or Render support before setting it.

`httpx` is now a runtime dependency (listed in `backend/requirements-runtime.txt` with `httpcore` and `certifi`; verified by installing that file with `--no-deps` in a clean venv, `pip check` clean, `import app.main` OK. The Docker daemon was not running locally, so the image itself was **not** built). The service keeps results nowhere: the backend holds a job for 1 hour; the web keeps only an in-memory `analysis_id → X-Client-Id` map. Not logged: SMS, IP, token, salt.

### SmishX on Render (P6.B)

Without a backend, `smishx-agent` is not-ready. To connect one that follows the [contract](API_CONTRACT.md#hợp-đồng-backend-smishx):

| Variable | Value |
|---|---|
| `SMISHX_WORKER_URL` | Stable HTTPS URL, no credentials/query; `http://` is rejected off loopback |
| `SMISHX_WORKER_TOKEN` | The backend's token; set as a Render secret in the dashboard, never in Git or the image |
| `SMISHX_TIMEOUT_SECONDS` / `SMISHX_HEALTH_TTL_SECONDS` | Optional; defaults 90 / 5 |

Live mode sends visitors' SMS to that backend and whatever providers it uses, so it needs the abuse, rate-limit and budget decisions required for any live inference first.

**An already-created Render service does not pick up `render.yaml` automatically** (auto-deploy is off). If it still has `SMISHX_RECORDED_RUNS_PATH` in the dashboard, remove it (a missing directory only leaves the engine not-ready), add `RESEARCH_ARTIFACT_PATH`, then manually deploy the reviewed commit.

The [Blueprint](../render.yaml) records these settings. For manual creation, choose **New → Web Service**, connect `TruongSn/web-application-Vigurad`, choose the reviewed branch/commit and Docker, retain the root context, select **Free**, configure the health check/environment above, and leave the Docker Command empty to use image CMD. Do not create a separate static site, backend, database or disk. Never change to a paid plan to resolve a free-tier limit without Owner authorization.

Per Render's [health-check documentation](https://render.com/docs/health-checks), the configured HTTP GET must return `2xx` or `3xx` within five seconds. `/api/v1/health` returns `200` with `{"status":"ok","api_version":"v1"}` and performs no inference, provider calls or artifact reads. App startup validates the frontend build before accepting traffic. This checks readiness to serve the public preview; engine readiness remains separate at `/api/v1/engines`. A deliberately unavailable engine must not trigger restart loops. Keep this endpoint outside future inference rate limits or authentication. Render cancels a new deploy that does not become healthy within 15 minutes; for running instances, consecutive failures stop traffic routing after 15 seconds and trigger a restart after 60 seconds. Actual Render timing and health events remain unverified until deployment.

Render must be connected to the operator account and have repository access before service creation. Publishing the local changes requires a reviewed commit available on the connected GitHub branch. Record the actual deployed commit, service ID, HTTPS URL and deploy result in STATUS only after observing them; `render.yaml` alone is not a deployment.

## Local production verification

From the repository root with Docker running:

```powershell
docker build -t viguard:p74a .
docker run --detach --name viguard-p74a-check --publish 127.0.0.1:10000:10037 --env PORT=10037 --memory=512m --cpus=0.5 --read-only --tmpfs /tmp:rw,noexec,nosuid,size=16m --cap-drop ALL --security-opt no-new-privileges viguard:p74a
cd frontend
npm.cmd exec -- playwright test --config playwright.production.config.ts
# After review, from any directory:
docker stop viguard-p74a-check
docker rm viguard-p74a-check
```

The non-default container port verifies `PORT` handling. Chromium tests use the actual production server without response fixtures: direct navigation/reload at desktop/mobile sizes, same-origin resources, API/not-ready states, missing assets/API errors, disabled docs/playground, request limits, privacy notice, keyboard navigation and reduced motion. Screenshots/traces stay in ignored `frontend/test-results/production/`. To repeat against a deployed HTTPS service, set `PRODUCTION_BASE_URL` to its observed URL in the process environment before running the same command. These tests send only synthetic input. CI includes the production image and smoke tests; local results do not establish a GitHub CI pass.

After a public deployment, verify HTTPS and HTTP→HTTPS, all six document routes, static fonts/JS/CSS, health, discovery, Lab03 research available and ViGuard pending, analysis/compare 503, JSON 404s, security headers and browser console. Inspect Render logs using synthetic requests; there must be no request body, OTP, provider error content or secrets. Check actual service plan and environment, not just the Blueprint. Free-tier cold starts can display a provider loading page before the app responds.

## Public verification record — 03/12/2026 (historical, before P6)

Observed URL: https://viguard-intelligence.onrender.com. Window: **03/12/2026 21:12–21:14 Asia/Saigon** (14:12–14:14 UTC). Owner reports deployed commit `0fbb6de`; local HEAD is `0fbb6deeba3358761b16cd4e2048e484728b8e33`. Public responses do not establish the deployed Git SHA; dashboard verification remains NOT RUN. Technical Lead review pending; this is smoke evidence, not checkpoint acceptance.

| Check | Result / observed evidence |
|---|---|
| HTTP to HTTPS | PASS: `curl.exe` without following redirects returned 301, Location `https://viguard-intelligence.onrender.com/` |
| Six document routes direct/reload | PASS: `/`, `/scanner`, `/investigation`, `/research`, `/research/viguard`, `/research/lab03`, 200 at 1440/390px in production suite |
| Fonts/JS/CSS | PASS: supplementary Chromium capture recorded 13 resources, all 200; Be Vietnam Pro, Space Grotesk, JetBrains Mono loaded |
| Health / engines / projects | PASS: 200, validated HealthResponse / EnginesResponse / ResearchProjectsResponse; engines ready=false |
| Both research reports | PASS: 200, ResearchReport JSON validation, status not_ready |
| Analyze / compare | PASS: both engine analyze requests 503 MODEL_NOT_READY, ErrorResponse validation; compare 503, CompareResponse validation with two independent engine results |
| Unknown API / disabled docs and dev | PASS: `/api/v1/unknown`, `/docs`, `/redoc`, `/openapi.json`, `/__motion` return 404 JSON NOT_FOUND / ErrorResponse |
| Security headers | PASS on 13 API/error responses: CSP, HSTS max-age=31536000, Permissions-Policy; X-Frame-Options DENY, X-Content-Type-Options nosniff, Referrer-Policy no-referrer, Cache-Control no-store |
| Browser console/CSP | PASS: production suite checks six routes; supplementary capture errors=[] |
| Keyboard / mobile / reduced motion | PASS: existing production tests, no layout overflow at tested widths |
| Cold start from confirmed sleep | NOT RUN: no evidence service was asleep before first request; no provider loading page observed. First health request TTFB 0.479059s, total 0.479893s, 200; do not interpret as cold start |
| Render logs / actual Free plan/env / deployed SHA | NOT RUN: no Render dashboard access in this verification; Owner-provided deployment details are not independent observations |

Commands run from root unless noted:

```powershell
curl.exe --silent --show-error --max-time 180 --dump-header tmp/public-smoke/first-headers.txt --output tmp/public-smoke/first-body.txt --write-out 'status=%{http_code} starttransfer=%{time_starttransfer} total=%{time_total} redirect=%{redirect_url}' https://viguard-intelligence.onrender.com/api/v1/health
curl.exe --silent --show-error --max-time 30 --output NUL --dump-header tmp/public-smoke/http-redirect.txt http://viguard-intelligence.onrender.com/
# In frontend, with TEMP/TMP on the workspace drive:
$env:PRODUCTION_BASE_URL='https://viguard-intelligence.onrender.com'
npx.cmd playwright test --config playwright.production.config.ts --output=../tmp/public-smoke/production --reporter=list
# Supplementary read-only scripts in ignored tmp/, from root:
backend/.venv/Scripts/python.exe tmp/public-smoke/api-check.py
node tmp/public-smoke/resources.cjs
```

Final commands exit 0. Production suite **4 passed (39.6s)**, no fixtures; only `TEST ONLY synthetic message` used for SMS. Supplementary script initially used Python-mode strict enum validation; corrected to `model_validate_json` for HTTP JSON and rerun successfully, without application changes. Evidence: ignored `tmp/public-smoke/{first-headers.txt,first-body.txt,http-redirect.txt,api-results.json,resources.json,production/}`. Scripts/cache/evidence remain outside Git. No source/workflow/Dockerfile/Render configuration changes; no commit/push. Public smoke supersedes the older lack of public verification; gates remain open.

## Security and readiness boundary

- Only `/`, `/scanner`, `/investigation`, `/research`, `/research/viguard`, `/research/lab03` serve the SPA document. React Router handles in-app navigation; trailing-slash requests redirect to the matching document route. `/assets` and `/licenses` use containment-checked static serving without symlink following. Unknown API endpoints, missing assets, filesystem-like paths and `/__motion` return sanitized JSON errors, never SPA HTML.
- Production disables `/docs`, `/redoc`, `/openapi.json`. Existing API schemas/contracts remain unchanged. All responses retain `no-store` and `nosniff`; referrer, framing, permissions, production HSTS and CSP headers are added. CSP permits self-hosted scripts/connections/fonts plus inline styles needed by Motion and build-generated data fonts/images. No remote scripts or telemetry; the browser calls no model provider.
- Requests retain the 64 KiB body limit, strict schema/5000-code-point SMS validation, bounded concurrency and timeout, sanitized validation/provider/internal errors. Concurrency is not per-client rate limiting. Startup logs are enabled; Uvicorn access logs are disabled. The app does not log or persist raw SMS, auto-open suspicious URLs, fetch SMS URLs or expose arbitrary file downloads. Render's own edge logs are outside application logging controls; never put SMS in query strings.
- Without a configured backend both engines return `ready=false` and `503 MODEL_NOT_READY`; compare preserves two independent errors. ViGuard research stays `not_ready`; Lab03 serves the reviewed aggregate when `RESEARCH_ARTIFACT_PATH` is set. No environment variable can make ViGuard ready. Scanner discourages OTPs, passwords, personal information and sensitive financial details.
- **Mandatory before any public live inference:** reviewed research/provenance handoff; per-client and global rate limits; abuse protection with safe client identification; enforced concurrency/time/token/tool/egress budgets; provider hard spending caps and alerts; an operator kill switch; privacy/consent and filtered logging; safety tests for URL/tool access. No paid LLM inference or unapproved model may be exposed by this checkpoint. Enabling an adapter requires a separate reviewed implementation and authorization.

## Free-tier operating limits

Render's official docs state that Free services spin down after 15 idle minutes and can take about a minute to restart; files are ephemeral, persistent disks and shell access are unavailable, and the workspace shares 750 free instance hours monthly. This preview must tolerate sleep/restarts and does not store uploads or state. Keep one service; do not add keep-alive traffic. It is not an inference capacity benchmark or availability commitment.

Free compute does not guarantee zero incidental charges: bandwidth/build usage can incur supplementary charges when a payment method is present. Review workspace usage and spend limits; do not add billing details, upgrade resources or authorize paid overages as part of this checkpoint. Without a payment method, usage exhaustion can suspend services/builds instead. Without a backend the preview makes no outbound calls. Render recommends Free for previews rather than production workloads.

Official references consulted: [Docker](https://render.com/docs/docker), [Web Services / PORT / HTTPS](https://render.com/docs/web-services), [Free services and limits](https://render.com/docs/free), [Health checks](https://render.com/docs/health-checks), [Blueprint fields](https://render.com/docs/blueprint-spec). Deployment state and verification evidence belong in [STATUS](STATUS.md).
