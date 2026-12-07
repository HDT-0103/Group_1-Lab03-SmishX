# SmishX live worker

Chạy đúng pipeline `main.SMSPhishingDetector` (nhánh `Tri_Test_Models`, prompt/thứ tự không sửa) cho 1 SMS và trả
verdict + evidence + execution steps thật. Xem `sandbox.md` để chạy bằng Docker và các giới hạn bảo mật.

- `POST /analyze` `{"text": "..."}` → `AnalysisResult` (`schema.py`); HTTP 200 (ok/degraded), 502 (không có verdict hợp lệ), 429 (bận/rate limit).
- `GET /health`.
- Model/endpoint chỉ đổi qua env (`config.example.env`). Model khác GPT-4o ⇒ `metadata.comparable_to_paper = false`.
- `verdict.label`/`confidence` là `null` khi model không trả; không bao giờ suy ra. Lỗi LLM không bị đổi thành nhãn "phishing" như fallback của code gốc.
- Test offline: `pip install -r worker/requirements.txt && pytest tests/test_worker.py`.
- Không local Docker: `cd worker && PUPPETEER_SKIP_DOWNLOAD=1 npm install`, đặt `CHROME_PATH`, rồi `python -m worker.server`.
