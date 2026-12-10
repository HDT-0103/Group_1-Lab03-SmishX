# Hợp đồng API SmishX backend v1 (bất đồng bộ)

Bản này thay cho `CONTRACT_for_Tri.md`. Trạng thái: **v1.0, Sơn đã duyệt hướng async + polling (2026-12-09)**. Đã thêm 7 điều chỉnh Sơn đề nghị; xem mục 8.

## 0. Phạm vi và kiến trúc

```
Trình duyệt ─▶ Web của Sơn trên Render (/api/v1/...) ──Bearer token──▶ SmishX backend (VM Oracle A1)
                giữ token, gắn X-Client-Id                       FastAPI + hàng đợi job + pipeline SmishX
                                                                    ├─ Jina Reader: nội dung trang + screenshot
                                                                    ├─ HEAD redirect (SSRF guard) + WHOIS
                                                                    └─ 1 LLM do người dùng chọn (qua API, hoặc 1 model local)
```

- Web của Sơn chứa **2 đồ án độc lập**, người dùng chuyển qua lại được:
  - **ViGuard**: engine `viguard-ml`, có backend riêng, không thuộc hợp đồng này.
  - **Lab03 (SmishX)**: engine `smishx-agent`. Hợp đồng này **chỉ** dành cho backend của engine này.

  Hai backend không dùng chung code, token, hàng đợi hay `analysis_id`.
- Hợp đồng này mô tả giao tiếp **giữa server web của Sơn và backend `smishx-agent`**. Trình duyệt không bao giờ gọi thẳng backend. Token chỉ nằm ở server Render.
- Toàn bộ workflow chạy ở backend. Web chỉ gửi SMS, sau đó hỏi định kỳ (poll) để nhận JSON.
- **Mỗi lần phân tích dùng đúng 1 model.** Người dùng được chọn model trong danh sách, nhưng không chạy so sánh nhiều model.
- Pipeline giữ nguyên prompt và thứ tự bước của `main.py` (nhánh `Tri_Test_Models`). Mọi điểm khác paper đều ghi trong `provenance.deviations`.
- **Ngôn ngữ đầu ra là tiếng Anh** (giữ nguyên prompt gốc), kể cả khi SMS gửi vào là tiếng Việt.
- **Screenshot không bao giờ được trả về.** Ảnh chỉ nằm trong `/tmp` của backend để model vision đọc, rồi bị xóa ngay sau bước đó.

### Kết quả gồm 3 phần, theo paper

Paper (mục 3.4 và Hình 2) yêu cầu đầu ra cho người dùng có đúng 3 thành phần: **quyết định** (decision), **giải thích** (explanation) và **lời khuyên** (advice). Mục 4.3 của paper chấm điểm "completeness" theo chính 3 thành phần này. Kết quả API được chia đúng như vậy:

| Phần | Trường | Lấy từ đâu trong pipeline |
|---|---|---|
| **1. Quyết định** | `decision` | JSON của bước `final_decision`: `category` → `label`, cùng `brand_impersonated` và các URL. |
| **2. Giải thích** | `explanation` | `message` là đoạn giải thích ngắn cho người dùng (bước `user_explanation`). Kèm `brief_reason`, và `detailed_report` (`rationales`, báo cáo chi tiết mà paper dùng làm nền để viết đoạn giải thích ngắn). |
| **3. Lời khuyên** | `advice` | Trường `advice` trong JSON của bước `final_decision`. |

Ngoài 3 phần trên, kết quả còn có **`evidence[]`: bằng chứng hỗ trợ**. Đây không phải một thành phần riêng trong paper. Paper yêu cầu phần giải thích phải "dựa trên bằng chứng", và `evidence[]` là dữ liệu **thật** mà các công cụ thu được (redirect, WHOIS, nội dung trang, screenshot, brand search), tức chính là những gì được đưa vào prompt quyết định. Frontend có thể hiện phần này sau nút "Xem bằng chứng". Trong phần nhận xét của user study trong paper, người dùng cũng muốn thấy nguồn của các dữ kiện.

- `explanation.message` được giữ **nguyên văn** do model viết. Theo paper, đoạn này cũng mở đầu bằng quyết định và kết thúc bằng lời khuyên. Backend không tự cắt đoạn văn ra thành từng câu, vì việc cắt đó sẽ là suy đoán. Quyết định chính thức luôn lấy từ `decision`, lời khuyên chính thức lấy từ `advice` (cả hai đều là dữ liệu có cấu trúc).

## 1. Quy ước chung

| Mục | Giá trị |
|---|---|
| Base URL | `https://<backend-host>/v1` |
| Auth | `Authorization: Bearer <SMISHX_BACKEND_TOKEN>` cho mọi endpoint trừ `/v1/health`. Thiếu hoặc sai trả `401`. |
| Định danh người dùng | `X-Client-Id: <chuỗi băm, 1..64 ký tự [A-Za-z0-9_-]>`, **bắt buộc** với `POST`, `GET` và `DELETE /v1/analyses...`. Server Render tính `HMAC(IP + muối bí mật)`, không gửi và không log IP gốc. Backend dùng giá trị này để (1) rate limit theo từng người, (2) **ràng buộc job với người tạo**: `GET`/`DELETE` bằng `X-Client-Id` khác với lúc tạo job sẽ nhận `404`, như thể job không tồn tại. |
| `analysis_id` | `an_` + 22 ký tự base64url, sinh từ **128 bit ngẫu nhiên** (`secrets`), không đoán được, không tăng dần. |
| Truy vết | `X-Request-ID` (tùy chọn). Backend trả lại giá trị này trong header phản hồi. |
| Content-Type | `application/json; charset=utf-8` |
| Thời gian | ISO 8601 UTC, ví dụ `2026-12-09T12:00:00Z` |
| Phiên bản | Mọi body đều có `"schema_version": "1.0"`. Đổi không tương thích thì lên `/v2`. |
| Giới hạn body | ≤ 8 KB. Vượt thì trả `413`. |

### Body lỗi (mọi mã khác 2xx)
```json
{ "schema_version": "1.0",
  "error": { "code": "DAILY_LIMIT_REACHED", "message": "Daily analysis limit reached",
             "retry_after_s": 3600, "reason": "The free daily quota of the service is used up." } }
```
`retry_after_s` và `reason` có thể là `null`. Với `429` và `503` luôn có `retry_after_s` và header `Retry-After`.

### Chuỗi văn bản luôn là văn bản thuần
Mọi chuỗi trong `evidence[].summary`, `evidence[].data`, `explanation.*`, `advice.items`, `warnings` và `error.message` có thể được suy ra từ **trang web lạ** hoặc từ đầu ra của model. Vì vậy backend:
- bỏ mọi thẻ HTML (`<...>`), ký tự điều khiển, và ký tự định hướng văn bản (bidi override) trước khi trả về;
- không bao giờ trả HTML; markdown (nếu model viết) được giữ dưới dạng ký tự thường, không có ý nghĩa định dạng.

Web vẫn phải **escape khi hiển thị** và không render markdown hay HTML từ các trường này. Link (nếu có) chỉ hiện dưới dạng chữ, không bấm được.
`message` là chuỗi cố định, an toàn để hiển thị. Không bao giờ chứa SMS, URL hay nội dung exception. Với 429 và 503 thì có thêm header `Retry-After`.

## 1A. Bảng input/output cho frontend (đọc mục này trước)

Mục này liệt kê **đầy đủ** những gì server web phải gửi và sẽ nhận về ở từng endpoint. Chỗ nào ghi **"Không có"** nghĩa là endpoint không nhận hoặc không trả thứ đó. Chi tiết và ví dụ nằm ở mục 2 và 3.

Quy ước trong bảng: **BB** = bắt buộc, **TC** = tùy chọn, **null?** = có thể là `null`.

### 1A.1 `GET /v1/health`
| | Nội dung |
|---|---|
| Header gửi | Không có (không cần token) |
| Query / path | Không có |
| Body gửi | Không có |
| Nhận về `200` | `{"status": "ok"}`. Không có trường nào khác (không có model, phiên bản, trạng thái bận). |
| Lỗi | Không có mã lỗi riêng. Backend chết thì request bị timeout hoặc lỗi mạng. |

### 1A.2 `GET /v1/engine`
| | Nội dung |
|---|---|
| Header gửi | `Authorization: Bearer <token>` (BB) |
| Query / path / body | Không có |
| Nhận về `200` | `schema_version` str · `engine_id` str (`"smishx-agent"`) · `name` str · `version` str · `taxonomy_version` str · `labels` [str] · `capabilities` [str] · `max_text_codepoints` int · `ready` bool · `mode` `"live"`\|`"recorded"`\|`"not_ready"` · `reason` str null? · `default_model` str null? · `limits` object (`daily_jobs_limit` int, `daily_jobs_remaining` int, `resets_at` time) |
| Ghi chú | Web gọi endpoint này để quyết định có hiện nút phân tích hay không (`ready`, `mode`, `limits.daily_jobs_remaining`). `/v1/health` chỉ cho biết backend còn sống. |
| Lỗi | `401` |

### 1A.3 `GET /v1/models`
| | Nội dung |
|---|---|
| Header gửi | `Authorization` (BB) |
| Query / path / body | Không có (không lọc, không phân trang) |
| Nhận về `200` | `schema_version` · `default_model` str null? · `models[]`, mỗi phần tử gồm: `model_id` str · `display_name` str · `provider` str · `kind` `"api"`\|`"local"` · `capabilities` [str] (có thể có `"vision"`, `"json_mode"`) · `ready` bool · `status` `"available"`\|`"rate_limited"`\|`"unavailable"` · `reason` str null? · `quota` object null? (`requests_per_day` int null?, `remaining_today_estimate` int null?, `resets_at` time null?) · `benchmark` object null? (xem mục 2.3) · `data_notice` str null? |
| Không có | Giá tiền, độ trễ dự kiến, mô tả dài của model |
| Lỗi | `401` |

### 1A.4 `POST /v1/analyses` (gửi SMS để phân tích)
| | Nội dung |
|---|---|
| Header gửi | `Authorization` (BB) · `Content-Type: application/json` (BB) · `X-Client-Id` (BB, chuỗi băm ≤64 ký tự) · `Idempotency-Key` (TC, ≤64 ký tự) · `X-Request-ID` (TC) |
| Query / path | Không có |
| Body gửi | `text` str (**BB**, 1..1000 code point) · `model` str (TC, một `model_id` trong `/v1/models`; bỏ trống thì dùng `default_model`) |
| Body **không nhận** | Ngôn ngữ đầu ra, id người dùng, danh sách nhiều model, URL riêng, ảnh, số điện thoại người gửi, tùy chọn bật/tắt từng công cụ. Gửi trường lạ sẽ bị `422 INVALID_INPUT`. |
| Nhận về `202` | `schema_version` · `analysis_id` str · `status` `"pending"` · `model` str · `queue_position` int null? · `poll_after_ms` int · `created_at` time · `expires_at` time. Header: `Location`, `X-Request-ID` (nếu đã gửi). |
| Không có trong `202` | Kết quả phân tích (phải gọi `GET` để lấy), thời gian ước tính hoàn thành |
| Lỗi | `401 UNAUTHORIZED` · `409 MODEL_NOT_READY` · `413 PAYLOAD_TOO_LARGE` · `422 INVALID_INPUT` · `422 UNKNOWN_MODEL` · `429 RATE_LIMITED` · `503 QUEUE_FULL` · `503 ENGINE_NOT_READY` |

### 1A.5 `GET /v1/analyses/{analysis_id}` (lấy tiến độ và kết quả)
| | Nội dung |
|---|---|
| Header gửi | `Authorization` (BB) · `X-Client-Id` (BB, giống lúc tạo job) · `X-Request-ID` (TC) |
| Path | `analysis_id` (BB, lấy từ `202`) |
| Query / body | Không có |
| Nhận về `200` | Đối tượng Analysis, xem bảng dưới |
| Lỗi | `401` · `404 NOT_FOUND` (id sai, đã quá 1 giờ, **hoặc `X-Client-Id` khác người tạo**) |

Các trường của Analysis, và khi nào trường đó có giá trị:

| Trường | Kiểu | Khi `pending` / `running` | Khi `completed` / `partial` | Khi `error` |
|---|---|---|---|---|
| `schema_version`, `analysis_id`, `engine_id`, `engine_version`, `model` | str | có | có | có |
| `status` | `pending`\|`running`\|`completed`\|`partial`\|`error` | có | có | có |
| `current_step` | str null? | tên bước đang chạy (`null` khi `pending`) | `null` | `null` |
| `queue_position` | int null? | số thứ tự khi `pending`, `null` khi `running` | `null` | `null` |
| `poll_after_ms` | int | có | có (frontend dừng gọi) | có |
| `created_at`, `updated_at`, `expires_at` | time | có | có | có |
| `latency_ms` | int null? | `null` | có | có |
| **`decision`** | object null? | `null` | **có** | `null` |
| `decision.label` | `phishing_or_spam`\|`legitimate` | | có | |
| `decision.is_malicious` | bool | | có | |
| `decision.taxonomy_version` | str | | có | |
| `decision.scores` | luôn `null` | | `null` | |
| `decision.brand_impersonated` | str null? | | có thể `null` | |
| `decision.urls` | [str] | | có thể rỗng | |
| **`explanation`** | object null? | `null` | **có** | `null` |
| `explanation.message` | str null? | | `null` nếu bước giải thích lỗi (status khi đó là `partial`) | |
| `explanation.brief_reason` | str null? | | thường có | |
| `explanation.detailed_report` | str null? | | thường có, ≤2000 ký tự | |
| `explanation.evidence_ids` | [str] | | có thể rỗng | |
| `explanation.method` | str | | `"smishx-llm-agent"` | |
| **`advice`** | object null? | `null` | **có** | `null` |
| `advice.items` | [str] | | có thể rỗng | |
| `evidence` | [EvidenceItem] | bổ sung dần | có | những gì đã thu được trước khi lỗi |
| `execution_trace` | [TraceStep] | bổ sung dần | có | các bước đã chạy |
| `warnings` | [str] | có thể rỗng | có thể rỗng | có thể rỗng |
| `provenance` | object | `null` | có | có (nếu đã khởi tạo model) |
| `error` | object null? (`code` str, `message` str) | `null` | `null` | **có** |

`EvidenceItem`: `id` str · `kind` str · `source` str · `status` `available`\|`unavailable`\|`error` · `url` str null? · `fed_to_model` bool · `summary` str · `data` object null? (cấu trúc theo `kind`, mục 3.5).

`TraceStep`: `id` str · `name` str · `source` str · `status` `completed`\|`failed`\|`skipped`\|`timeout` · `url_index` int null? · `summary` str · `latency_ms` int null? · `evidence_ids` [str].

`provenance`: `source` `live`\|`recorded` · `model` · `provider` · `endpoint_host` · `code_commit` · `run_at` · `comparable_to_paper` bool · `params` object · `deviations` [str] · `llm_calls` int · `llm_errors` [str].

### 1A.6 `DELETE /v1/analyses/{analysis_id}` (hủy job)
| | Nội dung |
|---|---|
| Header gửi | `Authorization` (BB) · `X-Client-Id` (BB, giống lúc tạo job) |
| Path | `analysis_id` (BB) |
| Query / body | Không có |
| Nhận về `202` | `schema_version` · `analysis_id` · `status` (trạng thái lúc nhận yêu cầu hủy) |
| Lỗi | `401` · `404 NOT_FOUND` (kể cả khi `X-Client-Id` khác người tạo) |

### 1A.7 Những thứ backend **không** cung cấp
| Không có | Lý do / thay thế |
|---|---|
| Điểm tin cậy, xác suất, mức rủi ro | Pipeline gốc không sinh ra. `decision.scores` luôn là `null`. |
| Phân biệt phishing với spam trong `decision` | Prompt gốc chỉ trả True/False. Đoạn `explanation.message` có thể nhắc riêng "spam" hay "phishing". |
| Ảnh screenshot hoặc link tới ảnh | Ảnh chỉ dùng trong backend rồi bị xóa. Chỉ có `screenshot_description`. |
| HTML hoặc nội dung trang gốc | Chỉ có tiêu đề, số ký tự và bản tóm tắt do LLM viết. |
| Nội dung SMS gốc trong kết quả | Backend không trả lại tin nhắn. Frontend tự giữ bản người dùng đã nhập. |
| Giải thích bằng tiếng Việt | **Đã chốt: giữ tiếng Anh** như prompt gốc (đúng paper). `message`, `brief_reason`, `detailed_report`, `advice` đều là tiếng Anh. Frontend có thể ghi chú cho người dùng rằng phần giải thích là tiếng Anh. |
| Chain-of-thought ẩn của model | Chỉ có `detailed_report`, là phần model được yêu cầu viết ra. |
| Lịch sử phân tích, tài khoản người dùng | Backend không lưu. Kết quả bị xóa sau 1 giờ. |
| Streaming (SSE, WebSocket) | Chỉ có gọi định kỳ (polling). |
| Thời gian ước tính hoàn thành | Chỉ có `queue_position` và `current_step`. |
| So sánh nhiều model trong một lần gọi | Mỗi job đúng 1 model. |
| Kết quả của ViGuard (`viguard-ml`) | Là backend riêng, không thuộc hợp đồng này. |

## 2. Endpoint

### 2.1 `GET /v1/health` (không cần auth)
`200 {"status":"ok"}`. Không trả thông tin gì khác.

### 2.2 `GET /v1/engine`
Mô tả engine, khớp với validator engine của frontend.
```json
{ "schema_version": "1.0",
  "engine_id": "smishx-agent", "name": "SmishX (LLM agent)", "version": "1.0.0+<commit12>",
  "taxonomy_version": "smishx-binary-v1", "labels": ["phishing_or_spam", "legitimate"],
  "capabilities": ["url_analysis", "domain_info", "page_text", "screenshot_analysis", "brand_search",
                   "user_explanation"],
  "max_text_codepoints": 1000,
  "ready": true, "mode": "live", "reason": null, "default_model": "gemini-3.5-flash" }
```
- `mode`: `live` nghĩa là chạy thật; `recorded` nghĩa là chỉ trả các run đã ghi sẵn (demo); `not_ready` thì `ready=false` và `reason` cho biết lý do.

### 2.3 `GET /v1/models`
Danh sách model người dùng chọn được, cùng tình trạng quota hiện tại.
```json
{ "schema_version": "1.0",
  "default_model": "gemini-3.5-flash",
  "models": [
    { "model_id": "gemini-3.5-flash", "display_name": "Gemini 3.5 Flash", "provider": "google-ai-studio",
      "kind": "api", "capabilities": ["vision", "json_mode"],
      "ready": true, "status": "available", "reason": null,
      "quota": { "requests_per_day": null, "remaining_today_estimate": null, "resets_at": null },
      "benchmark": null,
      "data_notice": "Free tier: the provider may use inputs to improve its products." },
    { "model_id": "qwen3-vl-8b", "display_name": "Qwen3-VL 8B (local)", "provider": "ollama",
      "kind": "local", "capabilities": ["vision", "json_mode"],
      "ready": true, "status": "available", "reason": null, "quota": null,
      "benchmark": { "dataset": "SmishX dataset (1,200 SMS, data/dataset.csv)", "n": 1200,
                     "positive_class": "phishing_or_spam",
                     "accuracy": 0.9075, "precision": 0.8938, "recall": 0.9170, "f1": 0.9052,
                     "measured_with": "Ollama qwen3-vl:8b-instruct, ctx 8192, Kaggle 2xT4, evidence collected 2026-11-27",
                     "same_setup_as_served": true,
                     "source": "experiments/benchmark_summary.json" },
      "data_notice": null }
  ] }
```
- `status`: `available` | `rate_limited` (tạm hết quota, xem `quota.resets_at`) | `unavailable` (lỗi provider hoặc chưa cấu hình).
- Model không có `vision` vẫn chạy được, nhưng bằng chứng screenshot sẽ không có mô tả và điều này được ghi vào deviation.
- `benchmark` chỉ điền khi nhóm đã đo thật trên dataset. Chưa đo thì để `null`.
  - Số đo lấy từ `experiments/evaluate.py` chạy trên kết quả offline (1.200 tin). Lớp dương là `phishing_or_spam` (gộp spam và smishing); `F1 = 2PR/(P+R)`. Bảng tổng hợp nằm ở `experiments/benchmark_summary.json` (không chứa SMS).
  - `same_setup_as_served = false` nghĩa là số đo được đo trên một cách chạy khác với model đang phục vụ trên web. Ví dụ Gemma: 83,75% đo bằng Ollama trên Kaggle, còn web gọi Gemma qua OpenRouter. Web có thể vẫn hiện con số này nhưng phải kèm ghi chú.
- Quota là **ước lượng của backend** (đếm request đã gửi). Provider có thể chặn sớm hơn.
- Cách backend tính (B6):
  - `quota.requests_per_day` lấy từ `models.yaml` (`null` nếu chưa biết hạn mức của provider). Đơn vị là **request LLM**, không phải job: mỗi lần phân tích tốn khoảng 3–7 request (trích URL, tóm tắt trang, mô tả ảnh, quyết định, giải thích).
  - `remaining_today_estimate` giảm theo số request backend đã gửi cho model đó trong ngày UTC. Kết quả lấy từ cache không tốn quota. Hết thì model chuyển `rate_limited` tới 00:00 UTC.
  - Khi provider trả HTTP 429, model bị tạm dừng 60 giây; mỗi lần 429 tiếp theo thì gấp đôi, tối đa 1 giờ. Một job thành công thì đặt lại về 60 giây. Lúc đó `status = "rate_limited"` và `quota.resets_at` là lúc mở lại.
  - Job đang chờ trong hàng của model vừa bị tạm dừng sẽ kết thúc ngay với `error.code = "LLM_QUOTA_EXCEEDED"`, không gửi thêm request.
  - Model `local` không có quota (`quota: null`).
  - `POST` với model đang `rate_limited` nhận `409 MODEL_NOT_READY` kèm `retry_after_s` và `reason`. Nếu **mọi** model đều không dùng được, `/v1/engine` trả `ready: false` và `POST` nhận `503 ENGINE_NOT_READY`, `retry_after_s` là thời gian chờ ngắn nhất.

### 2.4 `POST /v1/analyses`: tạo job
```json
{ "text": "<SMS>", "model": "gemini-3.5-flash" }
```
| Trường | Quy tắc |
|---|---|
| `text` | Bắt buộc. 1..1000 **code point** Unicode sau khi bỏ khoảng trắng ở hai đầu. Rỗng hoặc dài quá thì trả `422 INVALID_INPUT`. |
| `model` | Tùy chọn, **một** `model_id`. Bỏ trống thì dùng `default_model`. |
| Trường khác | Không nhận. Gửi trường lạ bị `422 INVALID_INPUT` (để phát hiện gõ nhầm tên trường). |

Header tùy chọn `Idempotency-Key` (≤64 ký tự): gửi lại cùng key trong vòng 10 phút thì nhận lại đúng job cũ, không tạo job mới.

Phản hồi `202 Accepted`, kèm header `Location: /v1/analyses/an_7f3c9e1a2b4d`:
```json
{ "schema_version": "1.0", "analysis_id": "an_7f3c9e1a2b4d", "status": "pending",
  "model": "gemini-3.5-flash", "queue_position": 1, "poll_after_ms": 2000,
  "created_at": "2026-12-09T12:00:00Z", "expires_at": "2026-12-09T13:00:00Z" }
```

| HTTP | `code` | Khi nào |
|---|---|---|
| 401 | `UNAUTHORIZED` | thiếu hoặc sai token |
| 413 | `PAYLOAD_TOO_LARGE` | body > 8 KB |
| 422 | `INVALID_INPUT` | `text` sai độ dài hoặc body sai dạng |
| 422 | `UNKNOWN_MODEL` | `model` không tồn tại |
| 409 | `MODEL_NOT_READY` | model đang `unavailable` hoặc `rate_limited` (ví dụ hết hạn mức ngày của riêng model đó). Có `retry_after_s` và `reason` nếu biết thời điểm mở lại. |
| 429 | `RATE_LIMITED` | `X-Client-Id` này gửi quá nhiều (mặc định 5 job mỗi 10 phút) |
| 429 | `DAILY_LIMIT_REACHED` | **hết trần số job/ngày của cả hệ thống** (mặc định 300 job/ngày, đặt bằng `GLOBAL_DAILY_JOBS`). `retry_after_s` tính tới 00:00 UTC. Job lấy từ cache không bị tính. |
| 503 | `QUEUE_FULL` | hàng đợi đầy (mặc định 20 job chờ) |
| 503 | `ENGINE_NOT_READY` | engine đang `not_ready` |

### 2.5 `GET /v1/analyses/{analysis_id}`: lấy trạng thái và kết quả
Frontend gọi lại sau mỗi `poll_after_ms` cho tới khi `status` là một trong `completed`, `partial`, `error`. Phản hồi luôn là `200` với body ở mục 3. Id không tồn tại hoặc đã hết hạn thì trả `404 NOT_FOUND`.

### 2.6 `DELETE /v1/analyses/{analysis_id}`: hủy (cố gắng hết sức)
Trả `202 {"schema_version":"1.0","analysis_id":"an_…","status":"<trạng thái lúc nhận yêu cầu hủy>"}`. Job đang chờ bị bỏ khỏi hàng đợi. Job đang chạy dừng sau bước hiện tại, và nhận `status: "error"` với `error.code = "CANCELLED"`. Gọi `DELETE` cho job đã xong thì không có tác dụng, vẫn trả `202`.

## 3. Đối tượng Analysis (body của `GET /v1/analyses/{id}`)

```json
{
  "schema_version": "1.0",
  "analysis_id": "an_7f3c9e1a2b4d",
  "engine_id": "smishx-agent",
  "engine_version": "1.0.0+1261e6a0b2c3",
  "model": "gemini-3.5-flash",
  "status": "partial",
  "current_step": null,
  "queue_position": null,
  "poll_after_ms": 2000,
  "created_at": "2026-12-09T12:00:00Z", "updated_at": "2026-12-09T12:00:41Z", "expires_at": "2026-12-09T13:00:00Z",
  "latency_ms": 18432,

  "decision": {
    "label": "phishing_or_spam",
    "is_malicious": true,
    "taxonomy_version": "smishx-binary-v1",
    "scores": null,
    "brand_impersonated": "USPS",
    "urls": ["https://dik.si/postal"]
  },

  "explanation": {
    "message": "This SMS message is likely a phishing attempt. … Do not click on the link …",
    "brief_reason": "Shortened link leads to a 3-day-old domain unrelated to USPS.",
    "detailed_report": "<rationales, tối đa 2000 ký tự>",
    "evidence_ids": ["ev_2", "ev_3"],
    "method": "smishx-llm-agent"
  },

  "advice": {
    "items": ["Do not respond to this message or access the link."]
  },

  "evidence": [
    { "id": "ev_1", "kind": "sms_extraction", "source": "llm", "status": "available", "url": null,
      "fed_to_model": true, "summary": "1 URL, brand: US POSTAL",
      "data": { "urls": ["https://dik.si/postal"], "brands": ["US POSTAL"] } },
    { "id": "ev_2", "kind": "redirect_chain", "source": "requests.head", "status": "available",
      "url": "https://dik.si/postal", "fed_to_model": true,
      "summary": "dik.si → example-track.top (2 hops)",
      "data": { "hops": [ {"host": "dik.si", "status": 301}, {"host": "example-track.top", "status": 200} ],
                "final_url": "https://example-track.top/" } },
    { "id": "ev_3", "kind": "domain_info", "source": "python-whois", "status": "available",
      "url": "https://dik.si/postal", "fed_to_model": true,
      "summary": "example-track.top registered 3 days ago",
      "data": { "registrar": "…", "creation_date": "2026-12-06", "expiration_date": "2027-12-06", "age_days": 3 } },
    { "id": "ev_4", "kind": "brand_search", "source": "google-custom-search", "status": "unavailable",
      "url": null, "fed_to_model": false, "summary": "Skipped: no Google key configured", "data": null }
  ],

  "execution_trace": [ /* TraceStep, mục 3.4 */ ],
  "warnings": ["Brand search skipped: no Google key configured."],
  "provenance": {
    "source": "live",
    "model": "gemini-3.5-flash", "provider": "google-ai-studio", "endpoint_host": "generativelanguage.googleapis.com",
    "code_commit": "1261e6a0b2c3", "run_at": "2026-12-09T12:00:41Z",
    "comparable_to_paper": false,
    "params": { "max_urls": 3, "max_redirects": 5, "screenshot_provider": "jina", "llm_timeout_s": 60,
                "analysis_deadline_s": 300, "has_jina_key": true, "has_google_key": false },
    "deviations": ["LLM is 'gemini-3.5-flash', not GPT-4o.", "Screenshots via Jina Reader, not Puppeteer."],
    "llm_calls": 5,
    "llm_errors": []
  },
  "error": null
}
```

### 3.1 Trạng thái
| Cấp | Giá trị | Ý nghĩa |
|---|---|---|
| Analysis | `pending` | đang chờ trong hàng đợi |
| | `running` | đang chạy. `evidence` và `execution_trace` được bổ sung dần; `decision`, `explanation` và `advice` vẫn là `null` |
| | `completed` | đủ cả 3 phần (quyết định, giải thích, lời khuyên), mọi bước đều `completed` |
| | `partial` | có `decision`, nhưng có bước `failed`, `skipped` hoặc `timeout` (ví dụ không có Google key, hoặc bước giải thích lỗi khiến `explanation.message = null`) |
| | `error` | **không có quyết định**. `decision`, `explanation` và `advice` đều là `null`, `error` khác null. Backend không bao giờ bịa nhãn. `evidence` đã thu được vẫn được trả về. |
| Bước trong `execution_trace` | `completed` \| `failed` \| `skipped` \| `timeout` | chỉ liệt kê bước **đã kết thúc**. Bước đang chạy nằm ở `current_step`. |
| `EvidenceItem.status` | `available` \| `unavailable` \| `error` | `unavailable` nghĩa là không có dữ liệu (link chết, không có key). `error` nghĩa là công cụ bị lỗi. |

`error.code` của Analysis thuộc: `LLM_QUOTA_EXCEEDED`, `LLM_PROVIDER_ERROR`, `LLM_INVALID_OUTPUT`, `DEADLINE_EXCEEDED`, `CANCELLED`, `INTERNAL`.

### 3.2 Phần 1: Quyết định (`decision`)
- `label` chỉ có 2 lớp: `phishing_or_spam` hoặc `legitimate`. Prompt gốc chỉ trả `category` True/False, nên **không tách được phishing với spam** (paper có nêu cả 3 loại trong đoạn giải thích, nhưng quyết định có cấu trúc chỉ có 2 lớp).
- `scores` luôn là `null`, vì pipeline không sinh độ tin cậy.
- `brand_impersonated` là `null` khi model trả `"non"` hoặc để trống.
- `urls` là các URL mà model trích ra từ SMS (bước `extract_urls_brands`).

### 3.3 Phần 2: Giải thích (`explanation`)
| Trường | Ý nghĩa |
|---|---|
| `message` | Đoạn giải thích ngắn, dễ hiểu cho người dùng (bước `user_explanation`, prompt gốc yêu cầu khoảng 3 câu, không dùng thuật ngữ kỹ thuật). Theo paper, đoạn này bắt đầu bằng quyết định, nêu lý do kèm bằng chứng, rồi đưa lời khuyên. Giữ nguyên văn. `null` nếu bước này lỗi; backend không thay bằng câu mặc định. |
| `brief_reason` | Lý do ngắn của bước quyết định (`brief_reason`). |
| `detailed_report` | `rationales`: báo cáo chi tiết mà prompt gốc yêu cầu model viết **trước khi** ra quyết định. Đây là đầu ra được yêu cầu, không phải chain-of-thought ẩn. Bị cắt ở 2000 ký tự. Frontend nên ẩn đi và chỉ hiện khi người dùng bấm "Xem chi tiết". |
| `evidence_ids` | Các bằng chứng `available` đã được đưa vào prompt quyết định (`fed_to_model = true`). Đây là phần mà giải thích dựa vào. |
| `method` | luôn là `"smishx-llm-agent"` |

### 3.4 Phần 3: Lời khuyên (`advice`)
| Trường | Ý nghĩa |
|---|---|
| `items` | Mảng lời khuyên, lấy từ trường `advice` của bước quyết định (thường là một câu). Rỗng nếu model không trả; backend không tự thêm lời khuyên mặc định. |

Lời khuyên cũng thường xuất hiện ở cuối `explanation.message`. Trường `advice.items` là bản có cấu trúc, để frontend hiện thành một khối riêng.

### 3.5 Bằng chứng hỗ trợ (`evidence[]`)

| Trường | Ý nghĩa |
|---|---|
| `id` | `ev_<n>`, đánh số liên tục theo thứ tự các bước trong `execution_trace`. Mọi id trong `execution_trace[].evidence_ids` và `explanation.evidence_ids` đều có trong `evidence[]`. |
| `kind` | `sms_extraction`, `redirect_chain`, `page_text`, `page_summary`, `domain_info`, `screenshot`, `screenshot_description`, `brand_search` |
| `source` | công cụ tạo ra bằng chứng: `llm`, `llm-vision`, `requests.head`, `jina-reader`, `python-whois`, `google-custom-search` |
| `status` | `available` \| `unavailable` \| `error` |
| `url` | URL mà bằng chứng này thuộc về. `null` với bằng chứng của cả tin nhắn. |
| `fed_to_model` | `true` nếu nội dung này **thực sự có trong prompt quyết định cuối** và có dữ liệu (`status = available`). Theo `main._build_detection_prompt`: `sms_extraction`, `redirect_chain`, `page_summary`, `domain_info`, `screenshot_description`, `brand_search` có thể là `true`; `page_text` (nội dung gốc) và `screenshot` (ảnh) luôn `false`, vì prompt chỉ nhận bản tóm tắt và bản mô tả. Khi Jina lỗi, prompt vẫn nhận một câu "không có thông tin về URL", nhưng bằng chứng đó vẫn tính là `false`. |
| `summary` | câu ngắn (≤300 ký tự) do backend viết từ dữ liệu thật. Không có HTML thô, không có nội dung exception. |
| `data` | dữ liệu có cấu trúc (bảng dưới), mọi trường tùy chọn, có thể `null` |

| `kind` | `data` |
|---|---|
| `sms_extraction` | `{ "urls": [str], "brands": [str], "urls_added_by_backend": [str] }`. `urls_added_by_backend` liệt kê các link **có nguyên văn trong SMS** mà model bỏ sót; backend tự thêm chúng vào để phân tích. Đây là điểm khác paper, được ghi trong `provenance.deviations`, và có thể tắt bằng `URL_FALLBACK=0`. |
| `redirect_chain` | `{ "hops": [{"host", "status"}], "final_url" }` |
| `page_text` | `{ "title": str, "chars": int }` (không trả nội dung trang) |
| `page_summary` | `{ "summary": str (≤600 ký tự) }`: bản tóm tắt trang do LLM viết, chính là nội dung được đưa vào prompt |
| `domain_info` | `{ "registrar", "creation_date", "expiration_date", "age_days" }` |
| `screenshot` | `{ "captured": bool }` (**không bao giờ có ảnh hay link ảnh**) |
| `screenshot_description` | `{ "description": str (≤600 ký tự) }`: mô tả ảnh do model vision viết |
| `brand_search` | `{ "results": [ { "brand": str, "top_domains": [str] } ] }` (mỗi brand trong SMS một phần tử) |

Bằng chứng chỉ gồm những gì **thật sự đã chạy**. Bước nào bị bỏ qua hoặc lỗi thì vẫn xuất hiện với `status` tương ứng, để người dùng thấy được backend thiếu thông tin gì.


### 3.6 `execution_trace[]`
```json
{ "id": "st_3", "name": "redirect_chain", "source": "requests.head", "status": "completed",
  "url_index": 0, "summary": "2 hops; final host example-track.top", "latency_ms": 812, "evidence_ids": ["ev_2"] }
```
`name` thuộc danh sách cố định sau, theo đúng thứ tự chạy (với mỗi URL lặp lại các bước có `url_index`):

| `name` | `source` | Có `url_index` | Thuộc phần |
|---|---|---|---|
| `extract_urls_brands` | `llm` | không | bằng chứng hỗ trợ (`sms_extraction`) |
| `redirect_chain` | `requests.head` | có | bằng chứng hỗ trợ |
| `page_text` | `jina-reader` | có | bằng chứng hỗ trợ |
| `page_summary` | `llm` | có | bằng chứng hỗ trợ |
| `domain_info` | `python-whois` | có | bằng chứng hỗ trợ |
| `screenshot_capture` | `jina-reader` (hoặc `puppeteer` khi chạy benchmark) | có | bằng chứng hỗ trợ |
| `screenshot_description` | `llm-vision` | có | bằng chứng hỗ trợ |
| `brand_search` | `google-custom-search` | không | bằng chứng hỗ trợ |
| `final_decision` | `llm` | không | quyết định + lời khuyên |
| `user_explanation` | `llm` | không | giải thích |

## 4. Ví dụ luồng gọi

```
POST /v1/analyses  {"text":"[US POSTAL] Your package is ready... https://dik.si/postal"}
→ 202 {"analysis_id":"an_7f3c9e1a2b4d","status":"pending","model":"gemini-3.5-flash","poll_after_ms":2000,...}

GET /v1/analyses/an_7f3c9e1a2b4d → 200 {"status":"running","current_step":"page_text","decision":null,"evidence":[ev_1, ev_2],...}
GET /v1/analyses/an_7f3c9e1a2b4d → 200 {"status":"partial","decision":{...},"evidence":[...],"explanation":{...},"advice":{...},...}
```

## 5. Giới hạn, thời gian, quyền riêng tư

| Mục | Mặc định (đổi qua biến môi trường) |
|---|---|
| Số job chạy đồng thời | 1 với model local. Model API có thể chạy 2 job song song nếu quota cho phép. |
| Hàng đợi tối đa | 20 job |
| Deadline mỗi job | 300 s. Quá hạn thì các bước còn lại nhận `timeout` |
| Timeout từng công cụ | HTTP 10 s, WHOIS 15 s, LLM 60 s, Jina screenshot 45 s |
| URL mỗi SMS | ≤ 3; redirect ≤ 5 hop, kiểm tra SSRF ở mỗi hop |
| Thời gian giữ kết quả | 1 giờ sau khi job xong, rồi xóa (`404`) |
| Cache | Theo `sha256(text, model, pipeline_version)`, giữ 1 giờ. Cache hit vẫn trả `analysis_id` mới, kèm `warnings: ["cached result"]`. |

- **Không log và không lưu SMS.** Nội dung tin chỉ nằm trong RAM cho tới khi job xong. Kết quả trả về không lặp lại nội dung SMS. Log chỉ ghi `analysis_id`, mã lỗi và thời gian.
- Nội dung trang và screenshot được gửi tới Jina và tới provider LLM mà người dùng chọn. Web cần một dòng thông báo cho người dùng, và hiện `data_notice` của model.
- Máy backend chỉ truy cập trực tiếp link qua request HEAD để lấy redirect. Nội dung trang và screenshot do Jina lấy.
- `comparable_to_paper` chỉ bằng `true` khi model là GPT-4o, có đủ Jina và Google key, và screenshot chụp bằng Puppeteer. Với web công khai thì luôn là `false`.

## 6. Danh sách model ban đầu (registry, cấu hình bằng file và biến môi trường)

Thêm một model chỉ cần một mục registry cộng API key, không phải sửa code. Quota cụ thể **phải kiểm tra lại trên trang chính thức** của từng provider khi cấu hình.

| `model_id` | Provider | Vision | Ghi chú |
|---|---|---|---|
| `gemini-3.5-flash` | Google AI Studio | có | Sơn đã chạy thử. Gói free có thể dùng dữ liệu gửi lên. |
| `gemini-3.5-flash-lite` | Google AI Studio | có | Sơn đã chạy thử. Quota rộng hơn bản Flash. |
| `qwen3-vl-8b` | Ollama (local, tải sẵn trên VM) | có | Đã benchmark: acc 90.75%. Chạy bằng CPU trên Oracle sẽ chậm. Cấu hình: `OLLAMA_CONTEXT_LENGTH=8192`, `OLLAMA_MAX_LOADED_MODELS=1` (đổi model thì chỉ nạp lại, không tải lại). |
| `qwen3.5-4b` | Ollama (local, tải sẵn trên VM) | có | Một bạn trong nhóm đang làm. Model nhẹ (~3.4GB), hợp với CPU của Oracle hơn bản 8B. Là model có chế độ "thinking", nên phải kiểm tra cách tắt thinking qua endpoint OpenAI-compatible, nếu không sẽ rất chậm trên CPU. Chưa benchmark. |
| `gemma3-12b` | **OpenRouter** (`google/gemma-3-12b-it:free`) thay vì chạy local | có | Cùng bộ trọng số với model đã benchmark (acc 83.75%, báo nhầm 184/622 tin hợp lệ). Nhưng nơi host có thể dùng mức lượng tử hóa và cấu hình khác với Ollama lúc chạy Kaggle, nên số đo **có thể không còn đúng**. Không tốn tài nguyên VM. Quota free khoảng 50 request/ngày nếu tài khoản chưa nạp tiền. Đề xuất để mặc định là tắt, hoặc ghi chú rõ tỉ lệ báo nhầm cao. Gemma qua Google AI Studio từng có báo cáo không hỗ trợ ảnh và JSON mode, nên không dùng đường này. |
| `github-gpt-4o` | GitHub Models | có | Gần với paper nhất. Quota thấp (vài chục request/ngày), giới hạn đầu vào ~8K token. Dịch vụ dành cho prototyping nên cần xem điều khoản trước khi mở cho người dùng thật. |
| `github-gpt-4o-mini` | GitHub Models | có | Quota cao hơn bản 4o. |
| `openrouter-<model>:free` | OpenRouter | tùy model | Chọn một model free có vision. Khoảng 50 request/ngày nếu tài khoản chưa nạp tiền. |
| `cf-llama-3.2-11b-vision` | Cloudflare Workers AI | có | Cần kiểm tra xem endpoint OpenAI-compatible có nhận ảnh không. |
| `groq-gpt-oss-20b` | Groq | **không** | Một bạn trong nhóm đang làm. Có JSON mode. Quota free khoảng 30 request/phút và **8K token/phút**, mà một SMS tốn vài nghìn token, nên chỉ chạy được khoảng 1–2 SMS mỗi phút. Bước screenshot sẽ không có mô tả. |
| `groq-gpt-oss-120b` | Groq | **không** | Quota free khá rộng. Bước screenshot sẽ không có mô tả. |

## 7. Ánh xạ sang định dạng engine của frontend

| Frontend (`engine_id = "smishx-agent"`) | Backend |
|---|---|
| `status` (`completed`/`partial`/`error`) | `status` |
| `result.analysis_id`, `engine_version`, `latency_ms`, `warnings` | cùng tên |
| `result.prediction.{label, taxonomy_version, scores}` | `decision.{label, taxonomy_version, scores}` |
| `result.explanation.summary` | `explanation.message` |
| `result.explanation.advice[]` | `advice.items[]` |
| `result.explanation.method` | `explanation.method` |
| `result.provenance.{source, model, endpoint_host, code_commit, run_at, comparable_to_paper}` | `provenance.*` |
| `result.evidence[]` (`id, kind, source, status, summary`) | `evidence[]` (bỏ qua các trường thừa) |
| `result.execution_trace[]` (`id, name, source, status, summary, latency_ms, evidence_ids`) | `execution_trace[]` |
| `error.{code, message}` | `error` |

Các trường mới mà frontend hiện chưa dùng (`decision.brand_impersonated`, `decision.urls`, `explanation.brief_reason`, `explanation.detailed_report`, `explanation.evidence_ids`, `evidence[].data`, `evidence[].fed_to_model`) là phần để Sơn hiển thị đủ 3 phần quyết định, giải thích và lời khuyên, cùng bằng chứng hỗ trợ.

### 7.1 Các màn hình dùng backend này thế nào
| Màn hình | Gọi backend |
|---|---|
| Trang Lab03 | `POST /v1/analyses` với model người dùng chọn (hoặc bỏ trống để dùng `default_model`) |
| `/compare` giữa 2 đồ án (đã có) | Server Render gọi song song backend ViGuard và backend này. Kết quả của backend này ánh xạ vào `engines[smishx-agent]`. |

Ở `/compare`, ViGuard có thể trả kết quả gần như ngay, còn backend này cần poll trong vài chục giây tới vài phút. Server Render nên hiện kết quả của mỗi engine ngay khi engine đó xong, không đợi cả hai.

## 8. Đã thống nhất với Sơn (2026-12-09)
1. Poll mỗi 2 giây từ server Render, không cần SSE. Khi `queue_position` lớn thì web giãn khoảng chờ.
2. `X-Client-Id = HMAC(IP + muối bí mật)`, không log IP, ≤64 ký tự. Gửi ở cả `POST`, `GET`, `DELETE`.
   - **Lưu ý:** nếu IP người dùng đổi trong lúc chờ (điện thoại chuyển từ Wi-Fi sang 4G), `GET` sẽ nhận `404`. Server Render nên lưu `X-Client-Id` đã dùng lúc tạo job (gắn với phiên của người dùng) và dùng lại giá trị đó khi poll, thay vì băm lại IP mới.
3. Hiện 3 phần (quyết định, giải thích, lời khuyên). `detailed_report` và `evidence[]` nằm sau nút mở rộng.
4. `/compare` dùng `default_model` của SmishX. Mỗi engine hiện kết quả ngay khi xong.
5. Đã thêm: `analysis_id` 128 bit ngẫu nhiên, job gắn với `X-Client-Id` của người tạo; trần job/ngày toàn hệ thống (`DAILY_LIMIT_REACHED`); quy tắc văn bản thuần; `benchmark` có nguồn và cách tính F1; `limits` trong `/v1/engine`.
6. Tiếng Anh cho phần giải thích: đồng ý.

## 9. Bộ ví dụ JSON mẫu (golden) và thời gian chạy

**Golden JSON** (SMS tổng hợp, không dùng tin thật) nằm ở [`docs/golden/`](golden/): `completed.json`, `partial_no_brand_search.json`, `error_llm_quota.json`, `running.json`, `pending.json`, `accepted.json`, `cancel_accepted.json`, `errors.json`, `engine.json`, `models.json`. Các file được **sinh từ chính code backend** (pipeline thật, LLM và mạng giả lập) và được `tests/test_views.py` kiểm tra theo schema. Test lỗi nếu file không còn khớp với code, nên file luôn đúng hợp đồng.

**Thời gian chạy điển hình của một job** (đã đo trên các run ghi lại; model local cần đo lại trên VM):

| Model | SMS không có link | SMS có 1 link (đủ screenshot) |
|---|---|---|
| `gemini-3.5-flash-lite` | ~2 s | ~9–12 s |
| `gemini-3.5-flash` | chưa đo | ~30–55 s |
| `groq-gpt-oss-20b` (đo 2026-12-09/10) | ~4–10 s | ~10–35 s (không có bước mô tả ảnh) |
| `qwen3.5-4b` trên laptop Intel i5, CPU (đo 2026-12-10) | ~80–130 s | ~150–350 s |
| Qwen3-VL 8B, Gemma 3 12B | không chạy trên host hiện tại | trình bày bằng số benchmark |

Đề xuất cho giao diện: hiện tiến độ theo `current_step`. Với model API, chỉ báo "quá lâu" sau 2 phút. Với model local, sau 20 phút. Nếu `GET` trả `404` thì coi như kết quả đã hết hạn.
