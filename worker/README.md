# SmishX live worker

Chạy đúng pipeline `main.SMSPhishingDetector` (nhánh `Tri_Test_Models`, prompt/thứ tự không sửa) cho 1 SMS và trả
verdict + evidence + execution steps thật. Xem `sandbox.md` để chạy bằng Docker và các giới hạn bảo mật.

- **API v1 bất đồng bộ** (cho web; hợp đồng ở `docs/api-contract.md`, ví dụ JSON ở `docs/golden/`):
  `GET /v1/health` · `GET /v1/engine` · `GET /v1/models` · `POST /v1/analyses` · `GET /v1/analyses/{id}` · `DELETE /v1/analyses/{id}`.
  Model lấy từ `models.yaml`, giới hạn đặt bằng env (`config.example.env`).
- API cũ (đồng bộ): `POST /analyze` `{"text": "..."}` → `AnalysisResult` (`schema.py`); HTTP 200 (ok/degraded), 502 (không có verdict hợp lệ), 429 (bận/rate limit). Chỉ bật khi chạy `--record` (dùng bởi `record_cases.py`) hoặc `WORKER_LEGACY_API=1`.
- `GET /health`.
- Model/endpoint chỉ đổi qua env (`config.example.env`). Model khác GPT-4o ⇒ `metadata.comparable_to_paper = false`.
- `verdict.label`/`confidence` là `null` khi model không trả; không bao giờ suy ra. Lỗi LLM không bị đổi thành nhãn "phishing" như fallback của code gốc.
- Test offline: `pip install -r worker/requirements.txt && pytest tests`.
- Không local Docker: `cd worker && PUPPETEER_SKIP_DOWNLOAD=1 npm install`, đặt `CHROME_PATH`, rồi `python -m worker.server`.
