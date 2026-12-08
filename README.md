# ViGuard Intelligence

Understand the message. Uncover the threat.

Website thống nhất cho ViGuard ML Engine (Vietnamese SMS classification) và Lab03 SmishX Agent Engine (LLM-based SMS phishing detection). Hai engine, taxonomy và hai research areas độc lập; kết quả và bằng chứng luôn có nguồn rõ ràng.

Giữ repository GitHub hiện tại. Website cũ chỉ là nguồn tham khảo để tái sử dụng có chọn lọc.

## Trạng thái

**Web đang chờ backend phân tích của Trí.** Web chỉ nhận tin nhắn và hiển thị kết quả qua API mỏng; nó không tự tìm kiếm, mở liên kết hay gọi LLM.

| Phần | Hiện trạng |
|---|---|
| SmishX (Deep/Compare) | `not-ready` cho đến khi nối một backend theo [hợp đồng](docs/API_CONTRACT.md#hợp-đồng-backend-smishx). Không có bản ghi hay ca demo đi kèm repo |
| ViGuard ML (Quick/Compare) | `not-ready`; biến môi trường hay file thả vào không làm nó sẵn sàng |
| `/research/lab03` | Có bản tổng hợp benchmark đã duyệt trong `backend/research_release/` (cần `RESEARCH_ARTIFACT_PATH`) |
| `/research/viguard` | Pending, chưa có artifact |

Design Quality chờ Project Owner duyệt; academic scope gate **OPEN**. Lịch sử checkpoint và nghiệm thu ở [STATUS](docs/STATUS.md). Playground `/__motion` chỉ có ở bản dev.

Từ một kết quả Scanner, chọn **Mở Investigation**. SMS/result chỉ giữ trong RAM của tab, ngữ cảnh điều tra có hạn 15 phút; URL/history chỉ nhận nonce, không lưu payload vào browser storage. Trở về Scanner giữ input/mode/outcomes; sửa input/mode hoặc clear sẽ hủy handoff. Direct entry/reload hiển thị empty state, không tự phân tích lại. Graph chỉ nối analysis→evidence theo cấu trúc response, không suy ra quan hệ hay xác minh. Mobile mặc định danh sách native. Workspace và graph tải lazy; Home không tải graph implementation.

Research dùng `RESEARCH_ARTIFACT_PATH/{viguard|lab03}/research.json`; xem [schema và handoff commands](docs/ML_INTEGRATION.md#phase-5--research-artifact-handoff). Để xem kết quả Lab03 ở local, đặt `$env:RESEARCH_ARTIFACT_PATH = (Resolve-Path backend\research_release).Path` trước khi chạy backend. Bảng dữ liệu luôn đọc được, chart ECharts chỉ tải khi người dùng chủ động mở.

## Chạy project sau khi clone/pull — Windows / PowerShell

Cài sẵn **Git**, **Python 3.12** và **Node.js ≥22.12** (đã kiểm chứng với Node 24.12.0). Mở PowerShell tại **thư mục gốc repo**, nơi chứa `backend/` và `frontend/`. Repo có thể nằm ở bất kỳ đường dẫn nào trên máy bạn.

### 1. Cài dependencies lần đầu

Environments và `node_modules` không nằm trong Git, nên người mới clone cần chạy:

```powershell
py -3.12 -m venv backend/.venv
.\backend\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
npm.cmd --prefix frontend ci
```

Nếu máy không có lệnh `py`, dùng `python -m venv backend/.venv` sau khi kiểm tra `python --version` là 3.12. Không cần activate environment hoặc thay đổi PowerShell execution policy.

Sau các lần pull tiếp theo, chỉ cần cài lại dependencies nếu `backend/requirements.txt` hoặc `frontend/package-lock.json` thay đổi; không cần tạo lại environment đã có.

### 2. Chạy backend — terminal 1

Từ thư mục gốc repo:

```powershell
.\backend\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000 --no-access-log
```

Giữ terminal này mở. Kiểm tra [API health](http://127.0.0.1:8000/api/v1/health) hoặc [Swagger](http://127.0.0.1:8000/docs).

### 3. Chạy frontend — terminal 2

Mở terminal PowerShell thứ hai tại thư mục gốc repo:

```powershell
cd frontend
npm.cmd run dev
```

Mở **http://127.0.0.1:5173/**. Các trang: [Scanner](http://127.0.0.1:5173/scanner), [Investigation](http://127.0.0.1:5173/investigation), [Research Center](http://127.0.0.1:5173/research). Giữ cả hai terminal mở khi sử dụng; nhấn **Ctrl+C** trong từng terminal để dừng.

Nếu báo cổng 8000 hoặc 5173 đã được sử dụng, thử mở các link trên để kiểm tra server đang chạy. Dừng instance cũ trong terminal của nó trước khi khởi động lại; Vite dùng strict port để giữ đúng cấu hình proxy.

**Mặc định khi chạy local:** cả hai engine báo chưa sẵn sàng, Investigation chưa có kết quả. Không cần model, API key, database, Docker hoặc Chromium để chạy giao diện. Ứng dụng đọc biến môi trường của tiến trình và không tự load `.env`; `backend/.env.example` liệt kê các biến.

### 4. Nối backend SmishX — tùy chọn

Đặt hai biến trong terminal backend trước khi khởi động:

```powershell
$env:SMISHX_WORKER_URL = "http://127.0.0.1:8099"   # https bắt buộc nếu không phải loopback
$env:SMISHX_WORKER_TOKEN = "<cùng giá trị WORKER_TOKEN của worker>"
```

Backend đang có là worker trong repo SmishX-Code, nhánh `live-worker` (xin chủ repo nếu nhánh chưa có trên remote). Chạy từ repo đó, theo `worker/README.md` và `worker/sandbox.md`:

```bash
cp worker/config.example.env worker/.env    # điền LLM_* và WORKER_TOKEN; không commit
docker compose up --build                   # 127.0.0.1:8099
```

Worker mở URL trong tin nhắn, nên chỉ chạy trong container; chỉ gửi tin hư cấu hoặc không nhạy cảm. Backend khác dùng được nếu trả đúng hợp đồng.

| Biến của web | Ý nghĩa | Mặc định |
|---|---|---|
| `SMISHX_WORKER_URL`, `SMISHX_WORKER_TOKEN` | Backend SmishX trực tiếp | trống (not-ready) |
| `SMISHX_RECORDED_RUNS_PATH` | Thư mục JSON kết quả đã duyệt để phát lại; repo không kèm file nào | trống |
| `SMISHX_TIMEOUT_SECONDS`, `SMISHX_HEALTH_TTL_SECONDS` | Giới hạn thời gian và cache health | 90, 5 |
| `RESEARCH_ARTIFACT_PATH` | Thư mục artifact nghiên cứu | trống (pending) |
| `ENGINE_TIMEOUT_SECONDS`, `MAX_CONCURRENT_ANALYSES` | Giới hạn của API | 30, 4 |
| `ALLOWED_ORIGINS`, `APP_ENV`, `FRONTEND_DIST_PATH`, `PORT` | CORS và production, xem [DEPLOYMENT](docs/DEPLOYMENT.md) | |

### 5. Xem bản build local — tùy chọn

Giữ backend ở terminal 1 chạy. Trong terminal frontend, dừng dev server bằng Ctrl+C rồi chạy:

```powershell
npm.cmd run build
npm.cmd run preview
```

Mở **http://127.0.0.1:4173/**.

## Backend checks và API contracts

Dependencies Python pin trong `backend/requirements.txt`. Có thể dùng `uv venv backend/.venv --python 3.12` và `uv pip install --python backend/.venv/Scripts/python.exe -r backend/requirements.txt` thay bước tạo/cài environment ở trên. Cấu hình đọc từ process environment.

API: `http://127.0.0.1:8000/api/v1/health`; Swagger: `http://127.0.0.1:8000/docs`. Vite dev/preview proxy `/api` sang backend. Khi chưa nối backend, hai engine đều trả 503 `MODEL_NOT_READY`; health 200 không có nghĩa model ready. Compare trả trạng thái/lỗi độc lập, không quy đổi taxonomy.

```powershell
backend/.venv/Scripts/python.exe -m pytest -q backend
backend/.venv/Scripts/ruff.exe check backend
backend/.venv/Scripts/ruff.exe format --check backend
backend/.venv/Scripts/python.exe backend/scripts/export_openapi.py --check
# Khi chủ động đổi contracts: bỏ --check, sau đó cd frontend và npm.cmd run api:generate.
```

[Architecture](docs/ARCHITECTURE.md), [API contract](docs/API_CONTRACT.md), [ML handoff](docs/ML_INTEGRATION.md). OpenAPI snapshot và generated TypeScript là contract sources được review. Công cụ sinh types `openapi-typescript@7.13.0` chạy trong tool environment riêng, không thay TypeScript 6 hoặc dependencies frontend.

## Frontend checks và browser tests — tùy chọn

Các lệnh dưới đây chạy từ `frontend/`, không bắt buộc để chỉ mở website. Foundation review tại `http://127.0.0.1:5173/__motion` (chỉ development). Fonts đóng gói local qua Fontsource, hỗ trợ latin/vietnamese; license SIL OFL trong `frontend/public/licenses/`. Home không cần backend; Scanner cần backend để hiện trạng thái kết nối.

```powershell
# Từ frontend/, tải Chromium local nếu chưa có:
npm.cmd run browser:install
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run build
npm.cmd run test:browser
npm.cmd run preview
```

Production preview tại `http://127.0.0.1:4173/`. Sau build, browser tests tự khởi động/reuse backend, Vite dev và preview; cần tạo Python environment trước. Chromium nằm trong `node_modules/.cache/ms-playwright`; screenshots/report nằm trong `test-results`/`playwright-report` và được ignore. Các bộ Scanner/Investigation giữ evidence riêng; ảnh/video có kết quả minh họa ghi TEST ONLY. Chạy riêng `npm.cmd run test:browser -- tests/investigation.spec.ts --output=test-results/investigation-focused` để giữ evidence các suite khác. Kết quả và giới hạn trong STATUS; không phải chứng nhận accessibility hoặc hiệu năng toàn diện. CI chạy trên GitHub cho mỗi push và pull request.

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

Secrets, SMS riêng tư, model lớn và tài liệu tham khảo chưa xác nhận quyền công bố không đưa vào Git. `docs/references/` mặc định ignored.

## Render public preview — P7.4a

Một Docker Web Service phục vụ cả FastAPI và frontend Vite production, cùng origin `/api/v1`. Xem [deployment, cấu hình và smoke tests](docs/DEPLOYMENT.md) và [trạng thái thực tế](docs/STATUS.md). Chưa nối backend phân tích thì public preview không có inference. Rate limiting, abuse protection và provider cost controls bắt buộc trước khi bật inference công khai.
