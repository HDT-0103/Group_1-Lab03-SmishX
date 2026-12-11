# ViGuard Intelligence — Bàn giao Claude Code

> **Lịch sử, đã lỗi thời.** Ảnh chụp trạng thái ngày 02/12/2026, giữ để tra cứu. Không dùng làm hiện trạng; xem [STATUS](STATUS.md).

Kiểm tra ngày **03/12/2026, hoàn tất khoảng 20:13, Asia/Saigon**. Snapshot source: `2504234f8f37237b62b133061b7e4511ff117efb`, branch `main`. Đây là bàn giao pre-integration, chưa phải final release hoặc xác nhận nghiệm thu P7.4a.

## 1. Kết luận để tiếp quản ngay

Ứng dụng đã có Home, Scanner, Investigation, Research Center và hai research areas; backend/contracts, hai adapter not-ready, production Docker/config và smoke tests đều có trong source. Baseline Phase 0–5, P7.1 và partial P7.2 được tài liệu ghi Technical Lead technically ACCEPTED; không suy rộng thành nghiệm thu thiết kế, nghiên cứu hoặc deployment.

**Việc tiếp theo nên giao: khắc phục clean-install frontend trong CI, rồi tiếp tục P7.4a sau review/ủy quyền.** GitHub Actions của HEAD đã chạy và **FAIL**, trái với ghi chú “CI NOT RUN” cũ: `npm ci` thiếu `@emnapi/core@2.0.0-beta.2` và `@emnapi/runtime@2.0.0-beta.2` trong lockfile. Backend checks của run này PASS; các bước frontend/build/browser/Docker sau đó SKIPPED.

HEAD đã **commit và push lên GitHub main**. Chưa thấy deployment branch hoặc PR. Chưa xác định được public service/URL; không có bằng chứng public HTTPS/API/routes thành công. Render plugin được tìm thấy nhưng `installed=false`, không cung cấp account/service access trong phiên kiểm tra. Điều đó không chứng minh người dùng chưa tạo service bằng cách khác.

**Phase 6 BLOCKED**: chưa có approved ViGuard model/pipeline hoặc SmishX implementation/provider/research handoff. Production không inference, không evidence/metrics giả. Design Quality **PENDING Project Owner**; academic gate **OPEN**.

### Cách hiểu trạng thái trong tài liệu này

| Nhãn | Ý nghĩa |
|---|---|
| IMPLEMENTED | Có source/config cụ thể; chưa tự động có nghĩa đã chạy thành công trên mọi môi trường |
| VERIFIED | Có lần kiểm chứng xác định, phải đọc kèm ngày/môi trường/phạm vi |
| PENDING | Còn review, quyết định hoặc bước xác minh chưa hoàn tất |
| BLOCKED | Thiếu dependency/quyền truy cập hoặc đang có lỗi ngăn tiến triển |
| NOT STARTED | Chưa có implementation tương ứng trong phạm vi kiểm tra |
| ACCEPTED | Chỉ dùng cho acceptance đã được ghi nhận; phân biệt technical, design và academic |

## 2. Nguồn và những mâu thuẫn đã đối chiếu

Đã đọc [MASTER_PLAN v1.1](MASTER_PLAN.md), [STATUS](STATUS.md), [ROADMAP](ROADMAP.md), phần liên quan của [PRODUCT_BRIEF](PRODUCT_BRIEF.md), [ARCHITECTURE](ARCHITECTURE.md), [API_CONTRACT](API_CONTRACT.md), [ML_INTEGRATION](ML_INTEGRATION.md), [DEPLOYMENT](DEPLOYMENT.md); kiểm tra source, Git history, runtime, local evidence và GitHub Actions qua connector chỉ đọc. Không khảo sát lại research repositories hoặc Deep Research.

| Thông tin cũ | Bằng chứng hiện tại / cách xử lý |
|---|---|
| STATUS P7.4a: main ở `f0fd554`, 8 modified + 10 untracked, chưa commit/push | Git local sạch lúc bắt đầu; GitHub main trực tiếp trả `2504234`, parent `f0fd554`. Không tiếp tục dùng số file bẩn cũ |
| STATUS/README: GitHub CI NOT RUN | Run `47102958991` tại HEAD đã completed/failure; xem mục verification |
| README phần đầu và đoạn lịch sử STATUS nói local-only | Quyết định Owner 02/12 cho P7.4a Render Free supersede local-only cho public preview; không mở live inference hoặc final academic release |
| MASTER_PLAN ghi chưa triển khai; Product Brief còn nhãn draft | Đây là snapshot định hướng ban đầu; source và checkpoint evidence sau đó cho thấy đã có ứng dụng. Không dùng checkbox cũ để kết luận hiện trạng |
| Canonical path khác nhau trong AGENTS/README/STATUS | Checkout thực tế và `git worktree list` hiện là `D:\HCMUS\HK7\ML\Project\web-application-Vigurad`. Các tài liệu từng ghi `...\Web\...` hoặc `...\ML\...`. Dùng cwd thực tế của repo đã xác minh; không di chuyển source theo đường dẫn cũ |
| AGENTS/CLAUDE header: GitNexus 2 symbols | Local metadata có 1.086 nodes, 2.255 edges, 65 processes, nhưng vẫn stale và chưa đăng ký đúng với registry hiện tại |

Chỉ tạo file bàn giao này. Không sửa các tài liệu mâu thuẫn trên trong nhiệm vụ audit; Claude có thể sửa gọn khi được giao checkpoint tiếp theo.

## 3. Tổng quan sản phẩm và kỹ thuật cần bảo toàn

Mục tiêu: một website giúp kiểm tra SMS, điều tra bằng chứng và trình bày nghiên cứu của hai đồ án độc lập. Ba lớp trải nghiệm Protect / Investigate / Research. Một website không có nghĩa gộp dataset, taxonomy, contribution hoặc bài nộp của hai nhóm.

- **Quick Scan:** `viguard-ml`, phân loại SMS tiếng Việt. Nhãn dự kiến Safe / Advertisement / Scam chưa phải mapping của model được bàn giao.
- **Deep Investigation:** `smishx-agent`, Lab03 SmishX; native taxonomy chưa xác nhận.
- **Compare:** hai engine chạy độc lập, có partial/error riêng; không ensemble hoặc suy diễn engine nào tốt hơn.
- Research tách `viguard` và `lab03`, paper/group origin, version, dataset/split/protocol và nguồn. Chưa có approved aggregate release production.
- MVP không mặc định có auth/admin/database, microservices, vector DB/RAG, automatic engine routing hoặc streaming. Learn/Human vs AI/About đầy đủ là scope sau, chưa triển khai.

**Stack thực tế:** React 19.3.1, React Router 8.5.3, TypeScript 6.0.3, Vite 8.3.8, Tailwind 4.3.5, Motion 14.14.0, Lucide 1.80.0. React Flow `@xyflow/react@13.0.3` cho graph; ECharts 6.1.0 cho chart lazy. UI primitives là source local trong `components/ui`; không giả định đã cài toàn bộ shadcn theo danh sách định hướng. Python 3.12, FastAPI 0.165.0, Pydantic 2.14.4, Uvicorn 0.55.0; dependencies pin trong requirements. Playwright Test 1.65.1 cho Chromium.

**Architecture:** React → same-origin `/api/v1` → FastAPI modular monolith → `AnalysisService` → `EngineRegistry` → hai adapter. Local Vite proxy sang 8000; production FastAPI phục vụ cả compiled frontend, không cần hai hosting services. Compare dùng async tasks, timeout/capacity và cleanup; không auto retry, không provider calls hoặc persistence hiện tại.

**Quyết định đã duyệt:** Palette A — Tidal Observatory; hero A — Signal Field; Editorial Cyber Intelligence, dark interactive hero/light editorial surfaces; fonts self-host Be Vietnam Pro, Space Grotesk, JetBrains Mono. Giữ palette HEX/tokens, native scroll, Motion + CSS/SVG và Canvas 2D hero; có pointer reaction/pause/lifecycle, static mobile/reduced-motion. Không mở lại concept hoặc thêm GSAP/Lenis/Iconify/WebGL theo mặc định skill. Design Quality tổng thể chưa được Owner ACCEPT.

**Data/privacy boundaries:** SMS chỉ trong RAM tab; Investigation handoff nonce opaque, expiry 15 phút, mất khi reload, clear/sửa input/mode làm invalidation. Không lưu SMS vào URL/history/browser storage hoặc backend logs. Suspicious URLs inert; graph edges chỉ analysis→evidence membership; `available` không có nghĩa verified. Public execution steps theo response array, chưa phải live tool events/stream; không xuất private chain-of-thought.

### Bản đồ repository

| Đường dẫn | Vai trò / điểm vào |
|---|---|
| `frontend/src/app/App.tsx`, `main.tsx` | Routes, app shell, DEV-only playground; lazy Investigation/Research |
| `frontend/src/pages/Home.tsx`, `components/hero/` | Home và Signal Field; B/C chỉ là prototype dev |
| `frontend/src/components/{layout,ui,motion}/`, `styles/` | Design/motion primitives, tokens và global styles |
| `frontend/src/features/scanner/` | Input, modes, readiness, submit/cancel/errors/results; `useScanner.ts` điều phối |
| `frontend/src/features/investigation/` | RAM `context.ts`, graph/list, inspector, public Trace; không gọi inference mới |
| `frontend/src/features/research/` | Research routes/report rendering, tables và chart lazy |
| `frontend/src/lib/api/` | Fetch client và generated `schema.d.ts`; nguồn type từ OpenAPI |
| `frontend/tests/`, `production-tests/` | Dev regression/TEST ONLY fixtures và smoke production không response fixtures |
| `backend/app/main.py`, `config.py`, `serve.py`, `frontend.py` | HTTP boundary, settings, production entrypoint, explicit SPA/static routes |
| `backend/app/{analysis,engines,contracts,errors}.py` | Service, adapter protocol/registry, API schemas và sanitized errors |
| `backend/app/research*.py` | Strict aggregate schemas và bounded allowlisted loader |
| `backend/scripts/`, `backend/tests/`, `backend/openapi.json` | Export/check/validate, backend tests, machine contract snapshot |
| `Dockerfile`, `.dockerignore`, `render.yaml` | Multi-stage build, build-context allowlist và Render Blueprint |
| `.github/workflows/checks.yml` | Backend/frontend/contracts/browser/container CI; hiện có run thất bại |
| `docs/`, `docs/design/preview.html` | Plans, decisions, handoffs và palette reference |
| `.agents/skills/`, `.claude/skills/`, `skills-lock.json` | Skills hiện có; không tự cài thêm |
| `.gitnexus/`, `tmp/`, `.venv/`, `node_modules/`, `dist/`, `test-results/` | Local ignored tooling/build/evidence; không đưa vào Git |

## 4. Tiến độ theo checkpoint

“VERIFIED lịch sử” nghĩa đã đối chiếu source/test files và record/evidence hiện có, không chạy lại toàn bộ browser suite trong phiên này. Acceptance là record của Technical Lead, không phải phán quyết mới của người lập handoff.

| Phase / checkpoint | Đã hoàn thành | Đang thực hiện / còn thiếu | Blockers | Bằng chứng và trạng thái |
|---|---|---|---|---|
| P0.1–P0.3 | Discovery, brief, governance, scope boundaries | Academic alignment còn OPEN | Rubric, Option, shared website/dataset permissions | Docs trong Git; technical ACCEPTED theo STATUS; academic PENDING |
| P1 | Design brief, 3 palette previews, Owner chọn A | Human Design Quality tổng thể | Owner review | DESIGN_BRIEF, preview, tokens; IMPLEMENTED, acceptance lịch sử; không dùng 168 contrast pairs để claim toàn UI |
| P1.5.1–P1.5.5 | React foundation, primitives/motion, 3 hero concepts, Signal Field reusable | Không cần bootstrap/concept lại | Không có blocker implementation foundation | Source `components/hero`, `motion`, tests foundation/heroes/finalization; VERIFIED lịch sử, technically ACCEPTED |
| P2.1–P2.4 | API v1, contracts/types, client/proxy, registry, independent not-ready adapters, timeout/capacity | Live models không thuộc foundation | Chờ research cho inference | `backend/app`, OpenAPI/types, CI backend PASS tại HEAD; IMPLEMENTED/VERIFIED, ACCEPTED |
| P3.1 | Full Home cinematic/responsive | Owner Design Quality | Owner review | Home/hero source + browser evidence P3/P7; IMPLEMENTED, VERIFIED lịch sử, technical ACCEPTED |
| P3.2–P3.4 | Quick/Deep/Compare, validation/readiness/cancel/error/partial; focused UX refinement | Live successful predictions chưa có | Research | Scanner/client/tests; 48 tests tại P3 rồi 84 toàn app tại P7 là lịch sử; technical ACCEPTED |
| P4 | Investigation RAM handoff, graph/list/inspector/public steps, mobile/failure fallback | Actual execution/evidence handoff; chưa có stream | SmishX outputs/provenance | `features/investigation`, fixtures có nhãn; IMPLEMENTED/VERIFIED lịch sử, technical ACCEPTED |
| P5.1–P5.3 | Research schema/loader/report, center + 2 areas, tables/charts | Approved paper/group data chưa import | Research/publication permissions | Research source, validator, fixture TEST ONLY; framework IMPLEMENTED/VERIFIED, content PENDING; technical ACCEPTED |
| P6.1 — ViGuard integration | Chỉ protocol/not-ready adapter đã có từ P2 | Model/preprocess/features/parity/evaluation integration NOT STARTED | Research handoff | `ViGuardMLAdapter.is_ready()` luôn False; BLOCKED |
| P6.2 — SmishX integration | Chỉ protocol/not-ready adapter, evidence UI | Agent/provider/tools/events integration NOT STARTED | Research handoff và safety/cost boundaries | `SmishXAgentAdapter.is_ready()` luôn False; BLOCKED |
| P7.1 + partial P7.2 | Một cycle polish, focused accessibility/privacy/path/lazy review | Full a11y/security/performance/inference evaluation chưa xong | Scope/thiết bị/research tùy hạng mục | P7 record 84/84 + 22/22; evidence dirs còn; technical ACCEPTED, full P7.2 PENDING |
| P7.4a | Docker/production source, local smoke lịch sử, đã commit/push | Clean-install CI FAIL; TL review; xác minh/tạo Render service và public smoke | Lockfile; Render access/URL chưa có | Commit 2504234, workflow failure, local production `.last-run.json` passed; IMPLEMENTED, public PENDING, CI BLOCKED |
| P7.4 final handoff | Có local/deployment docs và bản handoff kỹ thuật này | Research-aware release E2E, rubric/report/demo riêng, final acceptance chưa xong | P6 + academic gate | PENDING; bản handoff này không đóng final checkpoint |
| Learn/Human vs AI/About đầy đủ | Chưa có routes tương ứng | NOT STARTED, P1 nếu có thời gian | Chưa được giao | `App.tsx` chỉ có core routes; không tự mở scope |

P6.1/P6.2 ở bảng là cách phân chia hai engine theo yêu cầu bàn giao; Master Plan hiện liệt kê Phase 6 dạng checklist, không có brief nghiệm thu chi tiết riêng cho hai mã này.

## 5. P7.4a — Deployment thực tế

| Câu hỏi | Kết luận |
|---|---|
| Dockerfile đã có chưa? | Có, tracked trong HEAD: Node 24.12.0 build Vite bằng lockfile; Python 3.12 runtime, requirements subset + `pip check`; UID/GID 10001, root-owned app files |
| Production frontend/backend? | Source đã cấu hình: `APP_ENV=production`, `FRONTEND_DIST_PATH=/app/frontend`; FastAPI phục vụ 6 document routes và assets/licenses; `python -m app.serve` bind `0.0.0.0:$PORT`, default 10000, 1 worker/no access log |
| API và security? | Same-origin `/api/v1`, CORS allowlist phải rỗng production; disable Swagger/ReDoc/OpenAPI; CSP/HSTS/referrer/frame/permissions headers; unknown API/missing assets không fallback HTML; 64 KiB body limit và sanitized errors |
| Local build/smoke? | STATUS 02/12 ghi Docker build/pip check PASS, non-default PORT, read-only/cap-drop, resource limit, 4/4 Chromium PASS; local production `.last-run.json` còn `passed`. Chưa build lại ở phiên này |
| Deployment branch? | Không có branch riêng được quan sát: local một `main`; GitHub branches API chỉ trả `main`. `render.yaml` cũng chỉ định main; không bắt buộc tạo branch mới để hợp thức hóa lịch sử |
| Commit/push? | Có: 2504234 trên GitHub main. Thông tin chưa push trong STATUS đã lỗi thời |
| Render đã cấu hình? | Có Blueprint trong Git: 1 Docker Web Service, Free, Singapore, health `/api/v1/health`, auto-deploy off. **Account/service thực tế chưa xác minh**; Blueprint không chứng minh service tồn tại |
| Deploy thành công? | **Chưa xác minh**. Không có service ID, deployed commit, build log hoặc deployment result từ Render |
| Public URL? | **Chưa xác định**. GitHub repository homepage null, docs không có observed app URL, commit statuses không có deployment URL. Không đoán tên `onrender.com` |
| Public routes/API/HTTPS? | **NOT RUN** vì chưa có URL thật; local smoke không thay thế public verification |
| Blocker mới? | CI `npm ci` FAIL. Docker cũng dùng `npm ci`, nên có rủi ro cloud build tương tự; chưa có Render log để khẳng định Render thất bại cùng lỗi |

**Bước cần Owner/operator:** cung cấp quyền truy cập hoặc tự mở Render dashboard, xác nhận service nếu đã tạo, gửi observed HTTPS URL/service ID/deploy commit và sanitized build status; nếu chưa có service thì thực hiện connection/repository authorization và creation sau Technical Lead review, trong scope Free đã được Owner duyệt. Không cần gửi API keys/secrets trong chat. Không bật paid plan/provider/live inference. Nhiệm vụ audit này không cài/kết nối plugin, tạo service hoặc deploy.

Khi được tiếp tục: sửa clean-install trước → kiểm production build trên Linux → Technical Lead review → publish thay đổi mới khi được phép → kiểm tra hoặc tạo đúng một Free service theo [DEPLOYMENT](DEPLOYMENT.md) → xác minh actual plan/env/commit → public smoke. Health 200 chỉ chứng minh ứng dụng sống, không phải model ready.

Acceptance public: HTTPS/HTTP redirect, direct/reload cả `/`, `/scanner`, `/investigation`, `/research`, `/research/viguard`, `/research/lab03`; static fonts/JS/CSS; health/engines/projects/reports; analyze/compare not-ready đúng schema; JSON 404, docs/dev route bị khóa; headers, console/CSP, mobile/keyboard/reduced motion; synthetic-only input/log review và cold start thực tế. Ghi URL, deployed SHA, thời gian, log/test result rồi mới đề xuất đóng P7.4a. Không gán ACCEPTED thay Technical Lead.

## 6. Git, môi trường và lệnh tiếp quản

### Git snapshot

- Cwd và worktree duy nhất quan sát: `D:\HCMUS\HK7\ML\Project\web-application-Vigurad`.
- Branch `main`; HEAD và local `origin/main`: **2504234f8f37237b62b133061b7e4511ff117efb**.
- Remote: [TruongSn/web-application-Vigurad](https://github.com/TruongSn/web-application-Vigurad), fetch/push `https://github.com/TruongSn/web-application-Vigurad.git`.
- Baseline: `f0fd554af1e86ce4cc36ab2a6763e73d089af9e9` — `feat: complete product UI and pre-integration polish`.
- Chính xác **1 commit mới** sau baseline: [2504234 — Đang trong quá trình deploy](https://github.com/TruongSn/web-application-Vigurad/commit/2504234f8f37237b62b133061b7e4511ff117efb), 03/12/2026 19:09:53 +07; 18 files, +549/-25. Gồm production/config/tests/guide, README và status updates; không đổi OpenAPI/types/frontend manifest/lockfile so với baseline.
- Remote main xác minh bằng GitHub branches API; repo metadata `pushed_at` 03/12/2026 19:10:03 +07. `git ls-remote` qua shell bị network sandbox chặn, không dùng thất bại đó phủ nhận connector evidence.
- PR search toàn bộ trạng thái trả rỗng; branches API chỉ main. Không có PR được quan sát ở thời điểm audit.
- Lúc bắt đầu: **modified 0, staged 0, untracked 0**. Sau nhiệm vụ: chỉ **untracked `docs/HANDOFF_CLAUDE.md`**, không stage/commit/push.
- Ignored đang có `.gitnexus`, Ruff/pytest/pycache, `backend/.venv`, `frontend/node_modules`, `dist`, `test-results`, `playwright-report`, `tmp`. Không thêm các outputs này vào Git. `docs/references` không có ở checkout này; không thấy tracked model binaries/approved `research.json` release. Không suy rộng sang research repos ngoài phạm vi.

### GitNexus

Local `.gitnexus/meta.json`: indexed `2026-12-02T15:39:19.761Z` (=22:39 +07), `lastCommit=f0fd554`, 103 files / 1.086 nodes / 2.255 edges / 43 communities / 65 processes / embeddings 0; recorded dirtyPaths `[README.md]`. Đây là metadata index lịch sử, không phải dirty status hiện tại. HEAD đã thêm một commit và production files, nên index stale.

MCP `list_repos` phân trang đầy đủ không có ViGuard, chỉ các repo khác. CLI `query production --repo .` và pre-write `impact docs/HANDOFF_CLAUDE.md --direction upstream --repo .` đều không resolve được repo (`Repository "." not found`). Không có kết luận callers/processes/risk hợp lệ từ lần chạy này; **UNKNOWN/unresolved**, không LOW. Text/source fallback dùng cho audit sau graph failure; không sửa code symbols. File handoff mới chưa có refs hiện hữu.

Trước task sửa code tiếp theo, khôi phục đăng ký/index đúng checkout bằng runner đã có `node .gitnexus/run.cjs analyze --index-only`, rồi bind repo rõ ràng và kiểm freshness. Chạy impact cho symbol/file trước edit; HIGH/CRITICAL phải báo; UNKNOWN cần text confirmation. `detect_changes` trước commit, không chấp nhận partial/truncated. Phiên audit không reindex vì chỉ được tạo một handoff và không cần sửa application symbols; không đưa graph cũ thành bằng chứng code hiện tại an toàn.

### Runtime và tiến trình

| Thành phần | Quan sát mới trong phiên này |
|---|---|
| Node / npm local | v24.12.0 / 11.6.2 |
| Python local | `backend/.venv/Scripts/python.exe` chạy được: 3.12.14; FastAPI/Pydantic/Uvicorn khớp phiên bản ở mục stack |
| Python trên PATH | `python --version` không truy cập được executable; `py` không tồn tại trong shell này. Dùng explicit venv path đã có |
| Docker CLI | 29.1.3; có cảnh báo không đọc được user config trong sandbox |
| Docker daemon | `docker ps` không kết nối named pipe `docker_engine`; chưa có container inventory hiện tại. Không kết luận không còn image/container từ lịch sử |
| GitHub CLI | 2.97.0; GitHub connector đọc được repo/CI, không dump auth config |
| CI runtime mới nhất | Node v24.22.3 / npm 11.19.1; khác local và Docker Node tag. Đây là yếu tố cần điều tra, chưa chứng minh nguyên nhân gốc của lockfile |
| Processes | Thấy Node PIDs 9532, 24596 và node_repl 24392, 26916; chưa xác định là app servers. Không thấy Python/Uvicorn/Docker process trong inventory hiển thị |
| App ports | Không có listener/connection xuất hiện cho 8000/5173/4173/10000/10037 trong kiểm tra netstat; không có server app được xác nhận đang chạy. Không dừng Node/tool processes |

### Lệnh chạy (tham khảo, không được thực thi startup trong audit)

Từ root checkout, terminal backend:

```powershell
.\backend\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000 --no-access-log
```

Terminal frontend:

```powershell
cd frontend
npm.cmd run dev
# http://127.0.0.1:5173 ; API proxy -> 127.0.0.1:8000
# Build preview, sau khi build thành công, vẫn cần backend local:
npm.cmd run build
npm.cmd run preview
# http://127.0.0.1:4173
```

Máy mới: xem README về Python 3.12 venv/requirements và `npm ci`; **hiện clean install CI đang FAIL**, phải xử lý trước khi hứa người clone chạy được. Không cài dependencies trong nhiệm vụ audit này. Container production dùng `docker build -t viguard:p74a .` và image CMD `python -m app.serve`; lệnh resource-limited smoke đầy đủ ở DEPLOYMENT. Không dùng Vite dev/preview làm public server.

**Environment cần biết, không có secret values:** settings đọc process env, không tự load `.env`. Development defaults đủ chạy UI. `APP_ENV`, `FRONTEND_DIST_PATH`, `ALLOWED_ORIGINS`, `ENGINE_TIMEOUT_SECONDS` (default 30), `MAX_CONCURRENT_ANALYSES` (default 4), optional `RESEARCH_ARTIFACT_PATH`; `PORT` cho production entrypoint. Production cần app env production, `/app/frontend`, allowlist/research path rỗng cho preview; Render cấp PORT. `PRODUCTION_BASE_URL` dùng test HTTPS sau khi có URL; `PLAYWRIGHT_BROWSERS_PATH` trỏ cache local theo config. Không cần model/provider keys/database hiện tại; thêm biến env không làm adapters ready.

## 7. Chất lượng và verification

### Bằng chứng mới nhất tại HEAD

[GitHub Actions run 47102958991](https://github.com/TruongSn/web-application-Vigurad/actions/runs/47102958991), job `verify` / `144241194029`, push HEAD, ngày 03/12/2026 khoảng 19:10 +07:

| Kiểm tra | Kết quả mới nhất |
|---|---|
| Python dependency install | PASS trong CI |
| Ruff check / format | PASS; log có `All checks passed!`, 16 files formatted |
| OpenAPI snapshot drift | PASS trong bước backend CI; audit chạy lại explicit venv `-B ...export_openapi.py --check`, exit 0 |
| Backend pytest | **84 passed, 1 skipped, 1 warning**, 2.07s trong CI; không chạy lại pytest tại audit |
| Frontend `npm ci` | **FAIL EUSAGE**: thiếu `@emnapi/core@2.0.0-beta.2`, `@emnapi/runtime@2.0.0-beta.2` trong lockfile |
| Generate TypeScript + diff | **SKIPPED trong CI** vì install fail; không claim types drift check tại HEAD đã PASS |
| Frontend lint/typecheck/build | **SKIPPED trong CI**; lịch sử local PASS bên dưới |
| Chromium install / browser regression | **SKIPPED trong CI** |
| Docker build / production smoke | **SKIPPED trong CI** |
| Workflow tổng thể | **FAIL**; cleanup success không biến workflow thành PASS |

Lockfile có dependency refs trong wasm-related packages nhưng thiếu resolution entries tương ứng cho lỗi CI. Không sửa bằng bỏ `npm ci`, bỏ lockfile, bỏ tests hay upgrade hàng loạt. Cần task riêng xác minh clean install Linux và npm/runtime compatibility. Backend CI warning: Starlette TestClient dùng `httpx` deprecated, gợi ý `httpx2`; chỉ là warning hiện tại, không tự đổi pinned dependencies trong audit.

### Bằng chứng lịch sử còn giá trị nhưng có giới hạn

| Thời điểm / scope | Record và artifact hiện có | Giới hạn |
|---|---|---|
| P7, 30/11 | STATUS: frontend build/lint/typecheck/OpenAPI PASS, Chromium **84/84**, focused **22/22** exit 0. `.last-run.json` tại `p7-confirmed`, `p7-focused-final` vẫn passed; review captures ở `p7-review` | Không phải fresh run trên HEAD. Counts dựa checkpoint record; summary JSON không chứa toàn bộ count/exit log |
| P7.4a, 02/12 | STATUS: backend 84 PASS/1 SKIP, Ruff/format/drift, frontend lint/typecheck/build PASS; Docker build/pip check PASS; 4/4 production Chromium, 26.2s ngoài sandbox | Audit không rerun. `.last-run.json` production passed và captures còn, nhưng không có fresh Docker daemon để xác minh lại |
| Local production limits | Record container read-only, 512 MiB/0.5 CPU, UID 10001, PORT 10037→host10000, no access/body logs; image ~55.5 MB, idle ~36.5–38 MiB | Lịch sử, không load/security benchmark hoặc claim Render capacity |
| Contract stability | Git diff baseline→HEAD không đổi `backend/openapi.json` hoặc `schema.d.ts`; snapshot check mới PASS | Không thay thế TypeScript regeneration/diff CI đang SKIPPED |

Audit chỉ chạy kiểm tra read-only/metadata và OpenAPI `--check`, không build/lint/typecheck/browser/Docker/full suite lại; không có browser review mới trong nhiệm vụ này. Screenshot/video hiện có không được diễn giải thành đo FPS/motion smooth hoặc review mới.

**NOT RUN / còn thiếu quan trọng:** public HTTPS/routes/API smoke và cold start; clean-install/build/container green sau lỗi CI; hardware mobile, Firefox/WebKit, screenreader/forced colors, full WCAG/axe audit; DevTools frame pacing/GPU/heap/Core Web Vitals; load/abuse tests; latency/LLM cost/inference parity/evaluation thật. Canvas CPU samples lịch sử không thay full-frame profiling.

**Technical debt/limitations cần biết:** documentation drift nêu mục 2; lockfile/CI không tái lập được trên runner hiện tại; Docker Python tag chỉ pin minor 3.12, không digest; CI Node major khác exact Docker/local runtime. Chưa có per-client/global abuse limits và provider budget/kill switch cho live inference (capacity limit hiện tại không thay rate limit). Cần nghiên cứu/permission/protocol trước numerical claims. Chart chunk warning >500 kB và compiler directive warning đã ghi lịch sử; graph/chart lazy, chưa phải lý do tự rewrite. GitNexus thiếu taint layer trong record trước, không phải security all-clear.

## 8. Research integration — bàn giao riêng từng engine

### ViGuard ML / P6.1

**Hiện tại:** protocol và adapter not-ready; `get_info()` version/taxonomy_version null, `is_ready()` False; analyze 503 MODEL_NOT_READY. Model/preprocessing/features chưa tích hợp trong web repo. ML_INTEGRATION ghi model chưa train tại thời điểm handoff; audit không truy cập repo nghiên cứu nên không xác minh tiến độ training ngoài website mới hơn.

**Dataset/evaluation:** chưa có approved runtime release hoặc public research aggregates trong checkout; test fixture không phải dataset/evaluation của nhóm. Discovery từng ghi EDA checksum lệch snapshot, phải để research owner xác nhận/re-export; không dùng observation cũ làm mô tả dataset hiện tại.

**Thiếu để mở integration:** approved model/integrity/version/commit, exact training-serving preprocessing/features/tokenization; entrypoint và pinned runtime; native labels/mapping/score semantics; input limits/Unicode behavior, golden examples được phép; errors/timeouts/cancellation/resource limits; evaluation aggregates dataset/split/protocol, licenses và publication permission. Acceptance sau khi được giao: adapter chạy inference thật, golden parity với research output, giữ metadata/taxonomy, failure paths và research exports khớp snapshot; không train trong web repo.

### SmishX Agent / P6.2

**Hiện tại:** not-ready adapter, labels rỗng, versions null. Không có agent implementation import/entrypoint/provider/tool calls hoặc actual evidence/execution event integration. Website chỉ có contracts và renderer cho outputs tương lai; public steps final response không phải streaming execution trace. Available graph/trace trong tests là TEST ONLY.

**Thiếu để mở integration:** approved implementation/commit/runtime/interface; provider/model/config requirements không credentials; budgets/time/token/concurrency/cost/egress; native taxonomy; golden examples; real evidence source/provenance, stable IDs/reference semantics, public summaries/status/order/latency và event metadata nếu có; golden failure outputs; paper/group reproduction/evaluation exports với dataset/protocol và permissions. Cần privacy/consent, URL/tool restrictions, filtered logs và operator kill switch trước public inference. Mọi schema extension phải dựa output thật và được review, không tự dựng tool events hoặc chain-of-thought.

### Research publication và academic gate

Release là `<approved-root>/{viguard|lab03}/research.json`, UTF-8, schema 1.0, bounded 1 MiB/project. Validator source `research_contracts.py`, CLI `validate_research.py`; overview/report cùng một release. Cần sources/citations/locators, release attestation `public_aggregate`, reviewer/date, dataset/model origin/version, evaluation metrics/split/protocol. Attestation không phải scientific/academic approval. Không import legacy `overview.json`, raw SMS/dataset/model/private PDFs; fixtures không phải template để thay số rồi công bố.

Option 1/2 Lab03, rubric ViGuard, quyền dùng website chung, venue/dataset mới/license, contribution và common protocol/taxonomy mapping vẫn chờ nhóm/Owner/giảng viên. Không tự đóng academic gate hoặc so sánh accuracy hai engine khác protocol.

## 9. Backlog ưu tiên giao Claude

Mức P0/P1/P2 dưới đây là **độ ưu tiên công việc**, không phải Phase 0/1/2. Các đề xuất chưa phải lệnh implementation/deploy từ nhiệm vụ audit này.

| Ưu tiên / mục tiêu | Files liên quan | Dependencies | Acceptance criteria | Reasoning Effort | Owner approval |
|---|---|---|---|---|---|
| **P0 — Sửa clean-install CI frontend** | `frontend/package-lock.json`, kiểm `package.json`; `.github/workflows/checks.yml`, Dockerfile chỉ nếu có lý do runtime cần thiết | Repro Linux runner; quyền chạy dependency workflow ở task sau; GitNexus trước edit | Clean `npm ci` PASS, giữ dependency scope; generated type drift/lint/typecheck/build/browser/container smoke PASS ở runtime đã chọn; diff hẹp; không bypass checks | High | Cần giao task; sửa lockfile thường quy trong scope task không cần hỏi lại. Không upgrade stack/deps hoặc commit/push nếu chưa cho phép |
| **P0 — Khôi phục graph binding/freshness trước sửa symbols** | `.gitnexus/` local, runner hiện có; không chỉnh source ứng dụng | Đúng cwd/registry và quyền local tooling | list/query/context/impact bind đúng repo, index covers HEAD; ghi bounds/risk; không đưa cache vào Git | Medium | Không cần quyết định sản phẩm mới; nếu tooling cần cài hoặc ghi ngoài workspace phải xử lý quyền theo thực tế |
| **P0 — Xác minh service/deployment access** | `docs/DEPLOYMENT.md`, `render.yaml`, dashboard/log chỉ đọc | Owner/operator cung cấp Render access/observed URL hoặc connection | Biết có service hay chưa, actual Free/env/branch/deployed SHA/build result/URL; không đoán URL; không tạo service trùng | Medium | Account connection/repo authorization cần Owner/operator; audit không làm thay |
| **P1 — Hoàn thành P7.4a public preview** | Docker/config/production-tests nếu phát hiện lỗi; evidence update `docs/STATUS.md`, `ROADMAP.md`, `DEPLOYMENT.md` | CI/container green, TL review, Render access, reviewed commit; publish permission cho thay đổi mới | Một Free service, public smoke đầy đủ mục 5; URL/SHA/test/log/limits thực; TL xác nhận ACCEPTED | High | Public preview scope đã Owner duyệt 02/12; cần xác nhận workflow tiếp tục sau audit và quyền commit/push/deploy cụ thể; không paid/live inference |
| **P1 — Đồng bộ docs đang mâu thuẫn** | `README.md`, `docs/STATUS.md`, `ROADMAP.md`, `ARCHITECTURE.md`, `API_CONTRACT.md` khi liên quan | Dữ kiện Git/CI/deploy đã xác minh; một người sở hữu docs | Đường dẫn thực tế rõ, historical decisions có supersession; CI failure/public status trung thực, API docs dev-vs-production chính xác; không viết lại Master Plan | Medium | Không cần mở scope mới khi được giao docs; không tự đổi acceptance |
| **P1 — Owner Design Quality review** | Home/Scanner/Investigation/Research; `DESIGN_BRIEF.md`, evidence hiện có | Owner xem thực tế | Owner chốt quality/feedback rõ; nếu sửa, một cycle có scope + keyboard/mobile/reduced motion verification | Medium | **Có**, Owner quyết định; không mở lại palette/hero vô cớ |
| **P2 — Full a11y/performance/security scope** | UI theo phát hiện, backend boundary, test configs | Task audit cụ thể, thiết bị/tooling; research cho cost/inference | Ghi pass/fail/not-run theo đo thực; budget/safety gates trước public inference; không claim full WCAG/60FPS khi thiếu evidence | High | Cần giao scope; không tự thêm tools/dependencies |
| **P2 — Learn/Human vs AI/About, advanced motion** | Chưa có implementation route; thiết kế sau | Ưu tiên MVP và thời gian | Brief/AC riêng, dữ liệu hợp lệ, không ảnh hưởng approved flows | Medium–High | **Có**, mở scope mới |
| **BLOCKED — P6.1 ViGuard** | `engines.py`, contracts/service/tests và handoff docs theo cần thiết | Toàn bộ approved ViGuard release mục 8 | Golden parity, real version/taxonomy/scores/failures, no fake outputs | High | **Có**, research owner bàn giao + Owner giao integration/TL review |
| **BLOCKED — P6.2 SmishX** | Adapter/service/contracts/tests, Investigation chỉ khi output thật yêu cầu | Approved implementation/provider/tools/events, privacy/cost/safety gates | Real outputs/evidence/public events đúng provenance, timeout/cancel/budget/error tests; không expose private reasoning | High | **Có**, research/provider/publication approval và TL review |
| **BLOCKED — Research publication / final evaluation** | Research loader/schema/UI chỉ khi cần; approved release ở ngoài Git | Paper/group artifacts, dataset permissions và protocol/academic decisions | Validate release, đúng sources/versions, reproduce claims; final E2E và rubric hai đồ án riêng | High | **Có**, nhóm/Owner/giảng viên theo gate |

### Có thể chia hai Coding Agent thế nào?

Đề xuất cho **task sau**, không spawn agents trong audit này. Dùng hai worktrees/branches riêng từ cùng reviewed SHA; không dùng chung working directory, branch hoặc caches/output paths.

- **Agent A — build reproducibility:** chỉ sở hữu `frontend/package-lock.json`, nếu justified thì manifest/runtime CI/Docker; đọc logs, sửa minimal và verify clean Linux install/build. Không chỉnh STATUS/ROADMAP/design/research/contracts.
- **Agent B — deployment evidence/docs:** đọc-only source, kiểm Render/service khi đã có access; sở hữu docs STATUS/ROADMAP/DEPLOYMENT/README trong worktree riêng. Không chỉnh lockfile/workflow/Docker hoặc tự deploy thay Agent A. Khi cần sửa source thì gửi finding cho A/TL, tránh cùng sửa file.
- Technical Lead/integrator review A trước, đưa A vào B theo workflow được phép, rồi duy nhất một operator chạy publish/deploy và public smoke. Không hai agent cùng deploy hoặc cùng cập nhật service. Không cherry-pick/merge/commit khi chưa được phép. Phase 6 chưa thích hợp chia hai agent implementation vì cả hai handoff đều thiếu.

## 10. Hướng dẫn làm việc cho Claude Code

**Đọc đầu tiên:** file này → root `AGENTS.md` và `CLAUDE.md` → STATUS phần P7.4a + ROADMAP phase liên quan → DEPLOYMENT + CI run/log nếu nhận task build/deploy. MASTER_PLAN v1.1 giữ source of truth cho boundaries; chỉ đọc các sections liên quan task, không lập lại master plan. Task research đọc ML_INTEGRATION/API_CONTRACT/ARCHITECTURE và source tương ứng. Giải quyết khác biệt tài liệu bằng source/Git/evidence mới, không xóa lịch sử.

**Skills đã có:** sáu frontend skills được pin trong `skills-lock.json` và nằm trong `.agents/skills/`. GitNexus skill families nằm cả `.agents/skills/` và `.claude/skills/`. Không giả định Claude auto-discover `.agents` như Codex; đọc đúng SKILL.md hiện có khi cần, không cài/copy lại chỉ để hoàn tất handoff.

| Skill | Khi dùng |
|---|---|
| `frontend-design` | UI/layout/type implementation trong art direction được duyệt |
| `animation-systems` | Motion tokens/lifecycle/choreography, giữ reduced motion/pointer hero |
| `build-awwwards-quality-sites` | Creative references có scope; không áp stack/dependency defaults |
| `modern-web-guidance` | Web standards/accessibility/performance khi sửa HTML/CSS/client JS; đọc trước task liên quan |
| `unslop` | Focused visual review/refinement; không tự thay approved design |
| `webapp-testing` | Browser verification thật, keyboard/mobile/reduced-motion và evidence |
| `gitnexus-exploring/debugging/impact-analysis/refactoring/cli/guide` | Chọn đúng loại khám phá/debug/blast radius/refactor/tooling; graph first, impact trước edit |

**Không làm lại:** bootstrap React/FastAPI; tạo lại design system/palette/hero comparison; rebuild Scanner/Investigation/Research frameworks; thay not-ready bằng mock model; research lại concept toàn bộ; train/reproduce trong web repo; sửa/di chuyển research repositories hoặc source cũ chưa commit.

**Quy trình:** kiểm Git status/cwd và giữ work có sẵn → đọc brief/checkpoint liên quan → GitNexus impact/risk trước edit → minimal implementation đúng scope → checks phù hợp; reuse evidence khi hợp lệ → content/ignored/secret/permission/license review trước đề xuất Git → detect_changes đầy đủ trước commit → bàn giao ngắn và dừng Technical Lead review. Owner quyết định product/design/publication/budget; TL review kỹ thuật; coding agent không tự đóng gates hoặc chuyển phase. Không stage/commit/push/merge/deploy nếu chưa có quyền trong task tiếp tục; quyền public preview trước đây không cho phép live inference hoặc trả phí.

**Checkpoint kế tiếp đề xuất:** “P7.4a recovery — clean-install CI và deployment readiness”. Đầu ra trước mắt là minimal fix có verification và TL review; public deployment chỉ sau các dependency/quyền nêu trên. Phase 6 giữ BLOCKED; final handoff/academic gates giữ mở.

## 11. Phạm vi audit và bằng chứng bàn giao

Đã kiểm Git status/history/branch/worktree/ignored inventory, source/config/contracts, local evidence summaries, GitHub branch/repo/PR/CI jobs và filtered CI error logs; runtime/process/port/Docker availability; OpenAPI `--check` PASS. Không dump env/auth/secrets, không chạy application startup hoặc toàn bộ suite, không sửa source/dependencies/skills/research, không commit/push/merge/deploy/reset/clean/stash.

Bàn giao chỉ bổ sung `docs/HANDOFF_CLAUDE.md`. Các kết luận chưa xác minh được ghi PENDING/NOT RUN, đặc biệt public deployment. Người tiếp quản phải recheck trạng thái trước hành động vì GitHub/Render/processes có thể thay đổi sau snapshot này.
