# ViGuard Intelligence — Roadmap

02/12/2026 · Theo [Master Plan v1.1](MASTER_PLAN.md), với P7.4a Owner cho phép initial public preview trên Render Free, supersede quyết định local-only 30/11. Technical Lead technically ACCEPTED baseline Phase 0–5 và P7.1 + partial P7.2; P7.4a chưa ACCEPTED. Phase 6 vẫn **BLOCKED** chờ research handoff; Design Quality **PENDING**, academic gate **OPEN**. P0/P1/P2 feature priorities khác Phase numbers.

## Phase 0 — Discovery, Scope & Governance

- [x] P0.1 Discovery & Inventory — Technical Lead ACCEPTED theo chỉ thị người dùng.
- [x] Chuẩn bị P0.2 Product Brief với scope tạm thời, boundaries, flows và acceptance criteria.
- [x] Chuẩn bị P0.3 workflow, roadmap/status, README và Git ignore policy tối thiểu.
- [x] Technical Lead review/accept P0.2 + P0.3 — theo chỉ thị giao Phase 1.
- [ ] Academic scope gate: Option, rubric ViGuard, quyền dùng chung website, venue/dataset/protocol và contribution/evaluation alignment được xác nhận.

Deliverable hiện tại: Product Brief + governance docs. Academic gate **OPEN**; cho phép design exploration dưới scope tạm thời sau review/giao việc, không coi toàn bộ Phase 0 đã hoàn tất.

## Phase 1 — Design Research & Art Direction

**ACCEPTED** bởi Technical Lead. Project Owner đã trực tiếp xem [preview](design/preview.html) và chọn **A — Tidal Observatory** vì dễ nhìn hơn. Typography/spacing/layout là implementation baseline; hero production chưa chọn. Browser NOT RUN của Phase 1 là lịch sử; local Playwright foundation verification ở P1.5 đã khắc phục blocker này.

- [x] Nghiên cứu references/UX và visual identity; wireframe Home/Scanner/Investigation/Research desktop/mobile trong Design Brief; Codrops/Awwwards không truy cập được, không claim đã nghiên cứu.
- [x] **Color Research:** Adobe Color, Radix Colors, OKLCH, WCAG; ghi nguồn/rationale, phân biệt nguyên tắc và pixel audit chưa chạy.
- [x] Đề xuất **3 palette khác nhau**, giải thích harmony/phối màu và vai trò brand/neutral/semantic/data visualization; Master Plan chỉ là ứng viên ban đầu.
- [x] Preview cùng bố cục/nội dung cho 3 palette, mixed/light/dark và specimen tiếng Việt; 168 cặp contrast đạt threshold qua tính toán.
- [ ] Browser/manual review readability, glyph rendering, dark/light consistency, responsive và keyboard; NOT RUN, không đồng nghĩa contrast-token checks xác nhận toàn UI.
- [x] Project Owner chọn Palette A; giữ Editorial Cyber Intelligence, baseline tokens/layout và shortlist hero A/B/C. Không coi hero tĩnh là production hero.

Deliverable Phase 1: DESIGN_BRIEF và preview HTML. Hero A/B/C được triển khai ở P1.5.3; sau review Project Owner chọn A — Signal Field.

## Phase 1.5 — Creative Frontend & Motion Foundation

Dependency: Phase 1 shortlist/wireframes; cho phép phần frontend bootstrap tối thiểu từ Phase 2 sau khi được giao, không cần backend/model. Phase 2 tiếp tục sau motion gate.

- [x] P1.5.1: React/TS/Vite + Tailwind v4, Router/Motion/Lucide, App Shell và route skeletons; scripts/lockfile; Playwright và Chromium local. **Technical Lead ACCEPTED**.
- [x] P1.5.2: Palette A tokens, fonts self-host, UI primitives, motion tokens/Reveal/hover/press/section entrance và dev-only `/__motion`; build/lint/typecheck + 5 browser tests PASS, screenshots đã xem. **Technical Lead ACCEPTED**.
- [x] P1.5.3: Hero Comparison dev-only với Signal Field (Canvas 2D), Evidence Constellation và Liquid Intelligence (SVG); cùng nội dung/CTA, selector/replay/pause, pointer/idle/entrance và static touch/reduced-motion. **Technical Lead ACCEPTED**.
- [x] P1.5.3 verification: build/lint/typecheck + 12 browser tests PASS; sáu ảnh desktop/mobile và video pointer/switch local; kiểm keyboard/touch/overflow/cleanup cơ bản và production exclusion. Không claim FPS, memory hoặc Web Vitals đã đo.

- [x] Project Owner chọn **A — Signal Field** làm production hero; P1.5.3 Technical Lead ACCEPTED.
- [x] P1.5.4: Signal Field reusable trên Home skeleton; giữ pointer/idle/pause, touch/reduced-motion, DPR cap và cleanup. Không làm full Home P3.1.
- [x] P1.5.5: route entrance, Reveal/section, TextReveal, StaggeredContent, button feedback, shared tab indicator/panel transitions, Disclosure và scroll story. Motion specification gọn trong DESIGN_BRIEF; không thêm dependencies.
- [x] Technical Lead **technically ACCEPTED** P1.5.4 + P1.5.5 theo chỉ thị P3.1. Chất lượng thiết kế Home chưa được Project Owner duyệt.

Gate: concept và motion foundation được duyệt với bằng chứng; thiếu browser verification ghi NOT RUN, chưa claim chất lượng đạt.

Project Owner chuyển **P3.1 lên trước Phase 2** để nâng chất lượng Home thành visual baseline. Phase 2 đã được Technical Lead ACCEPTED theo chỉ thị giao P3.2–P3.4. Drawer/trace tiếp tục theo trang thực ở phase phù hợp. Academic gate vẫn OPEN.

## Phase 2 — Technical Foundation

- [x] P2.1: FastAPI + Python 3.12 `.venv`, dependencies pin; giữ frontend đã có và routing.
- [x] P2.2: API v1/Pydantic/OpenAPI snapshot + generated TypeScript; health/discovery, analysis/compare, research overview schema/loader tối thiểu.
- [x] P2.3: Registry và hai adapter not-ready độc lập; structured errors, timeout/capacity/cancellation cleanup, partial Compare; không có live inference.
- [x] P2.4: Typed API client + Vite proxy; `/scanner` hiển thị kết nối/readiness thật và retry. Lint/tests/config/README và CI workflow đã bổ sung; GitHub CI chưa chạy. Chưa triển khai Scanner UI.

Gate: contracts và foundation test được, không bịa inference. Reuse source cũ chỉ chọn lọc khi được giao; không di chuyển/sửa source chưa commit ở checkout cũ.

30/11/2026: **ACCEPTED** bởi Technical Lead theo chỉ thị giao Scanner. Xem [STATUS](STATUS.md), [architecture](ARCHITECTURE.md), [API](API_CONTRACT.md), [handoff](ML_INTEGRATION.md). Backend/contracts giữ nguyên trong P3.2–P3.4; academic gate OPEN; không stage/commit/push/deploy.

## Phase 3 — Core Product Experience

- [x] P3.1 implementation: Home đầy đủ với Signal Field, responsive navigation, SMS hư cấu tương tác, hai engine độc lập, hành trình sử dụng, research editorial, CTA/footer; visual self-review/refinement và browser evidence.
- [ ] Project Owner trực tiếp review P3.1 và **ACCEPT Design Quality** trước khi lấy Home làm visual baseline cho các trang còn lại.
- [x] P3.2 + P3.3: Scanner Quick/Deep/Compare qua API client thật; Unicode validation, samples hư cấu, readiness/gating, loading/cancel/timeout/error/partial, chống response cũ và submit trùng; result render giữ taxonomy/score semantics.
- [x] P3.4: Focused Home/Scanner UX review desktop/mobile, một refinement cycle; shared tab indicator, keyboard, reduced motion, contrast samples và bundle baseline. Full 48 Chromium tests PASS; success/partial dùng test-only transport fixtures có nhãn, production vẫn not-ready.

**Technically ACCEPTED** bởi Technical Lead theo chỉ thị giao Phase 4; **Design Quality PENDING Project Owner**. Inference/trace/evidence thật tiếp tục chờ research handoff; không coi fixtures là live inference.

Gate: input → result/not-ready thật; demo/live rõ ràng, không mất SMS hoặc kết quả engine thành công.

## Phase 4 — Investigation Workspace

- [x] Investigation route thật; Scanner handoff bằng opaque nonce + RAM theo tab, giữ engine/input/outcomes khi quay lại; mất khi reload, invalidated khi sửa input/mode, expiry 15 phút và clear chủ động.
- [x] Evidence graph chỉ đọc, deterministic analysis→evidence associations; chọn/highlight/zoom/pan/fit; inspector và native list đồng bộ, mobile mặc định list; không suy ra semantic relations hoặc verified status.
- [x] Public execution steps theo đúng thứ tự array, source/status/summary/optional latency và evidence references; ID trùng/thiếu không tự join. Không timestamp, live progress, tool events hoặc chain-of-thought tự tạo.
- [x] Desktop/mobile browser review + một refinement cycle; keyboard/reduced motion, inert untrusted text, graph failure fallback; lazy workspace/graph, fixtures TEST ONLY tách production.
- [x] Technical Lead technically ACCEPTED Phase 4 theo brief giao Phase 5; Design Quality vẫn PENDING Project Owner.
- [ ] Research handoff cho pipeline/evidence provenance, verification và execution events thật; chưa tích hợp engine/provider/tools.

**Technically ACCEPTED.** Gate: chỉ có available/unavailable/error theo contract; available không có nghĩa verified. Trace hiện là public steps trong final response, chưa phải full research execution trace integration. Academic gate OPEN.

## Phase 5 — Research Center

- [x] P5.1: file-based `research.json`, versioned strict schemas, nguồn/publication attestation, IDs/protocol/metric semantics; bounded safe loader, report endpoint và overview projection; CLI/schema export/validation và generated types.
- [x] P5.2/P5.3: Research Center + hai route độc lập, scope/dataset/EDA/method/model/evaluation/errors/reproducibility/source sections, paper/group results tách biệt; loading/pending/invalid/network/retry thật.
- [x] Modular ECharts/SVG lazy theo explicit chart action: count distributions, confusion matrix và model comparison trong cùng evaluation; tables accessible giữ nguyên khi chart lỗi; không có số liệu minh họa trong production.
- [x] Focused desktop/mobile review và refinement; actual browser/backend/contract checks, fixtures TEST ONLY tách app; evidence/limits trong STATUS.
- [ ] Approved research artifacts, exact paper material, pipeline descriptions và group experiments/new-dataset/contribution được bàn giao; chưa có nội dung để import vào production.
- [x] Technical Lead technically ACCEPTED Phase 5 theo brief giao P7.1 + partial P7.2.
- [ ] Owner review Design Quality.
- [ ] Quantitative cross-engine comparison chỉ khi protocol/mapping hợp lệ; Learn/Human vs AI và About đầy đủ là P1 nếu đủ thời gian.

**Technically ACCEPTED.** Gate: nghiên cứu đúng nguồn, không thay artifact thiếu bằng số liệu paper/demo; availability/publication attestation không phải academic approval. Design Quality PENDING; dừng trước Phase 6, không nhận đóng góp tái sử dụng là phát minh mới.

03/12/2026 — Lab03 đã chọn Option 1 theo xác nhận mới của nhóm. Khung ứng dụng thực tiễn riêng `/research/lab03` đã bổ sung, bốn hồ sơ bằng chứng vẫn trống; lint/typecheck/build và full Chromium 87/87 PASS local. Chưa có đóng góp/kết quả nghiên cứu được xác nhận; chờ Technical Lead review kỹ thuật và thiết kế, không đổi acceptance Phase 5 hoặc mở Phase 6. Xem [STATUS](STATUS.md).

## Phase 6 — ML Integration

**BLOCKED — research handoff chưa sẵn sàng; chưa bắt đầu/chưa hoàn thành.** Resume sau khi nhận deliverables được duyệt theo [ML_INTEGRATION](ML_INTEGRATION.md) và có chỉ thị tiếp theo; không training trong repo web.

- [ ] Nhận ViGuard pipeline/dependencies/labels/golden examples; nhận Lab03 pipeline/provider/tools/interface và phạm vi reproduction.
- [ ] Tích hợp từng engine độc lập, golden prediction parity, failure paths và research exports khớp snapshot.
- [ ] E2E với dữ liệu được phép; dataset mới evaluation và taxonomy/protocol được xác nhận trước quantitative claims.

Gate: inference thật có version/provenance, reproducibility và permissions; không training trong website. Có thể tích hợp sớm từng engine khi handoff sẵn sàng, không phá boundaries.

## Phase 7 — Polish & Evaluation

- [x] P7.1 pre-integration: một focused product-wide refinement cycle, giữ Palette A / Signal Field / self-hosted type; sửa typography, spacing, research links/title và mobile focus; browser evidence và giới hạn trong STATUS. **Technically ACCEPTED** theo local checkpoint; Design Quality PENDING Owner.
- [x] Partial P7.2: focused accessibility, lazy-loading/privacy/path review, research handoff checklist và local Git scope proposal; không thay cho full audit hoặc đánh giá inference.
- [ ] DevTools frame-pacing / Web Vitals và full accessibility audit khi có scope/thiết bị phù hợp; không suy ra smooth motion từ screenshots/video.
- [ ] Security/privacy/external-tool restrictions, latency/LLM cost và đánh giá contribution theo protocol thật; không claim lợi ích chưa đo.
- [ ] **P7.4a — Initial Public Deployment on Render:** implementation + local container verification xong, chờ Technical Lead review và Render connection. Một Docker Free Web Service, same-origin FastAPI + Vite, honest not-ready, security boundaries và deployment guide. Public service/URL/HTTPS verification chưa có; chỉ đóng checkpoint sau deployment evidence thực tế, xem [STATUS](STATUS.md) và [DEPLOYMENT](DEPLOYMENT.md).

03/12/2026: P7.4a clean-install fix đã kiểm chứng trên hai Linux Node/npm runtimes và production container; thay đổi ở working tree, chờ Technical Lead review. GitHub Actions sau fix NOT RUN (chưa commit/push); checkpoint vẫn mở, xem [STATUS](STATUS.md).

- [ ] **P7.4 — Final Handoff:** local workflow, smoke/E2E với research artifacts được phép khi có, limitations và bàn giao cuối theo rubric từng đồ án. Public preview không thay thế final research integration/academic handoff.

Gate: Definition of Done Master Plan được kiểm chứng, limitations rõ; báo cáo học thuật và links truy cập hợp lệ.
