# ViGuard Intelligence

Understand the message. Uncover the threat.

Website thống nhất cho ViGuard ML Engine (Vietnamese SMS classification) và Lab03 SmishX Agent Engine (LLM-based SMS phishing detection). Hai engine, taxonomy và hai research areas độc lập; kết quả và bằng chứng luôn có nguồn rõ ràng.

Canonical workspace: `D:\HCMUS\HK7\ML\web-application-Vigurad`. Giữ repository GitHub hiện tại. Website cũ chỉ là nguồn tham khảo để tái sử dụng có chọn lọc sau này.

Local checkpoint 30/11/2026: Technical Lead technically ACCEPTED implementation được hỗ trợ Phase 0–5 và P7.1 + partial P7.2. Website development **PAUSED**; Phase 6 **BLOCKED** chờ research handoff. Design Quality **PENDING**, academic gate **OPEN**. Final release chỉ chạy **local**; public cloud deployment ngoài scope. P7.4 là **Local Release & Final Handoff**, chưa hoàn thành.

## Trạng thái

P0.1, P0.2 + P0.3, Phase 1 và Phase 1.5 **technically ACCEPTED**. Giữ Palette A — Tidal Observatory và **Signal Field**. P3.1 Production Home được chuyển lên trước Phase 2, đã triển khai và **chờ Project Owner design review**; technical acceptance không đồng nghĩa Design Quality được duyệt. Academic scope gate vẫn **OPEN**.

Home giữ cinematic Signal Field và visual identity hiện hữu. Phase 2–4 đã technically ACCEPTED; Design Quality chờ Project Owner. `/scanner` có Quick/Deep/Compare qua API thật và `/investigation` có graph/list/inspector cùng public execution steps theo contract. Hai engine vẫn not-ready; result previews chỉ ở tests, không có mock production mode. Research Center tại `/research` và `/research/{viguard|lab03}` đọc aggregate artifacts có schema/provenance; production hiện pending, chưa có kết quả nghiên cứu được công bố. Phase 5 và P7.1 + partial P7.2 pre-integration polish đã technically ACCEPTED; website tạm dừng, Phase 6 BLOCKED chờ research handoff. Playground dev-only `/__motion` giữ A/B/C và motion foundation.

Từ một kết quả Scanner, chọn **Mở Investigation**. SMS/result chỉ giữ trong RAM của tab, ngữ cảnh điều tra có hạn 15 phút; URL/history chỉ nhận nonce, không lưu payload vào browser storage. Trở về Scanner giữ input/mode/outcomes; sửa input/mode hoặc clear sẽ hủy handoff. Direct entry/reload hiển thị empty state, không tự phân tích lại. Graph chỉ nối analysis→evidence theo cấu trúc response, không suy ra quan hệ hay xác minh. Mobile mặc định danh sách native. Workspace và graph tải lazy; Home không tải graph implementation.

Research dùng `RESEARCH_ARTIFACT_PATH/{viguard|lab03}/research.json`; xem [schema và handoff commands](docs/ML_INTEGRATION.md#phase-5--research-artifact-handoff). Bảng dữ liệu luôn đọc được, chart ECharts chỉ tải khi người dùng chủ động mở. Ảnh center, pending pages và chart TEST ONLY ở `frontend/test-results/research-review/`; chạy riêng `npm.cmd run test:browser -- tests/research.spec.ts --output=test-results/research-focused` từ `frontend/`.

## Backend local và API contracts

Python 3.12, môi trường riêng `backend/.venv`; dependencies pin trong `backend/requirements.txt`. Từ root, nếu Python 3.12 có trên PATH:

```powershell
python -m venv backend/.venv
backend/.venv/Scripts/python.exe -m pip install -r backend/requirements.txt
backend/.venv/Scripts/python.exe -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000 --no-access-log
```

Có thể dùng `uv venv backend/.venv --python 3.12` và `uv pip install --python backend/.venv/Scripts/python.exe -r backend/requirements.txt` thay hai bước tạo/cài môi trường. Không cần activate. Cấu hình đọc từ process environment; `backend/.env.example` là mẫu, không tự load `.env`. Không cần model hoặc provider key để chạy foundation.

API: `http://127.0.0.1:8000/api/v1/health`; Swagger: `http://127.0.0.1:8000/docs`. Vite dev/preview proxy `/api` sang backend. Hai engine đều trả 503 `MODEL_NOT_READY`; health 200 không có nghĩa model ready. Compare trả trạng thái/lỗi độc lập, không quy đổi taxonomy.

```powershell
backend/.venv/Scripts/python.exe -m pytest -q backend
backend/.venv/Scripts/ruff.exe check backend
backend/.venv/Scripts/ruff.exe format --check backend
backend/.venv/Scripts/python.exe backend/scripts/export_openapi.py --check
# Khi chủ động đổi contracts: bỏ --check, sau đó cd frontend và npm.cmd run api:generate.
```

[Architecture](docs/ARCHITECTURE.md), [API contract](docs/API_CONTRACT.md), [ML handoff](docs/ML_INTEGRATION.md). OpenAPI snapshot và generated TypeScript là contract sources được review. Công cụ sinh types `openapi-typescript@7.13.0` chạy trong tool environment riêng, không thay TypeScript 6 hoặc dependencies frontend.

## Chạy frontend local

Node hiện kiểm chứng: 24.12.0. Từ repository root trong PowerShell:

```powershell
cd frontend
npm.cmd ci
npm.cmd run dev
```

Mở `http://127.0.0.1:5173/`; foundation review tại `http://127.0.0.1:5173/__motion` (chỉ development, không xuất hiện ở production). Fonts đóng gói local qua Fontsource, hỗ trợ latin/vietnamese; license SIL OFL trong `frontend/public/licenses/`. Home không cần backend; `/scanner` cần backend để hiện trạng thái kết nối.

```powershell
# Từ frontend/, tải Chromium local nếu chưa có:
npm.cmd run browser:install
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run build
npm.cmd run test:browser
npm.cmd run preview
```

Production preview tại `http://127.0.0.1:4173/`. Sau build, browser tests tự khởi động/reuse backend, Vite dev và preview; cần tạo Python environment trước. Chromium nằm trong `node_modules/.cache/ms-playwright`; screenshots/report nằm trong `test-results`/`playwright-report` và được ignore. Bộ kiểm tra có 84 Chromium tests (79 regression hiện có + 5 product-polish checks). Evidence polish tại `frontend/test-results/p7-review/final/`; các bộ Scanner/Investigation giữ evidence riêng; ảnh/video có kết quả minh họa ghi TEST ONLY. Chạy riêng `npm.cmd run test:browser -- tests/investigation.spec.ts --output=test-results/investigation-focused` để giữ evidence các suite khác. Kết quả và giới hạn trong STATUS; không phải chứng nhận accessibility hoặc hiệu năng toàn diện. CI workflow đã cấu hình, chưa được chạy trên GitHub.

## Định hướng kỹ thuật

React + TypeScript + Vite, Tailwind/shadcn primitives; Motion + CSS/SVG và native scrolling mặc định. Backend Python + FastAPI theo Modular Monolith + Engine Adapter Pattern. ECharts `echarts@6.1.0` (lazy research charts), React Flow `@xyflow/react@13.0.3` cho evidence graph chỉ đọc; charts để phase phù hợp. Model/training và Lab03 reproduction phát triển riêng; website chỉ tích hợp pipeline/artifacts có provenance, không training model mới.

MVP mục tiêu gồm Home cinematic nhẹ, Scanner Quick/Deep/Compare, Investigation/evidence và hai khu vực Research. Demo phải ghi nhãn; thiếu engine hiển thị not-ready, không giả kết quả. Palette A và Signal Field đã được chọn; Design Quality tiếp tục chờ Project Owner duyệt.

## Tài liệu

- [Master Plan v1.1](docs/MASTER_PLAN.md): source of truth.
- [Product Brief](docs/PRODUCT_BRIEF.md): scope tạm thời, user flows và acceptance criteria.
- [Roadmap](docs/ROADMAP.md): phase/gates, bao gồm Color Research bắt buộc.
- [Status](docs/STATUS.md): trạng thái, quyết định và blockers hiện tại.
- [Discovery Report](docs/DISCOVERY_REPORT.md): snapshot P0.1 đã được chấp nhận; các trạng thái lịch sử giữ nguyên.
- [Agent workflow](AGENTS.md): quy tắc làm việc và GitNexus.

Secrets, SMS riêng tư, model lớn và tài liệu tham khảo chưa xác nhận quyền công bố không đưa vào Git. `docs/references/` mặc định ignored; workspace hiện chưa có reference PDFs hoặc approved research exports. Người clone repo cần nguồn được phép chia sẻ từ Project Owner. Checkpoint hiện tại chỉ cho phép một commit local, không push/deploy.
