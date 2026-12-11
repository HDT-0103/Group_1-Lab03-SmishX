# SmishX Development Setup Guide

This guide provides practical, step-by-step instructions for establishing a local development environment for the SmishX reproduction project.

---

## 1. System Requirements & Compatibility Matrix

| Component | Documented Original Requirement | Actually Tested by Our Team | Unverified / Caution |
| :--- | :--- | :--- | :--- |
| **Operating System** | macOS / Linux / Windows | **macOS (Darwin 25.x / x86_64)** | Windows native bash / WSL2 |
| **Python** | 3.8+ (Conda 3.9 recommended) | **Python 3.10.19** | Python 3.12+ (potential whois deprecations) |
| **Node.js** | Node.js 16+ | **Node.js v22.21.0** (npm 11.6.4) | Node.js < 16 |
| **OpenAI API** | `gpt-4o` access | Tested via offline schema mocks | Live rate limits under heavy batch load |
| **Jina Reader** | `https://r.jina.ai/` | API format verified | Jina free-tier rate limits |
| **Google Custom Search** | API Key + Search Engine ID | API schema verified | Daily free quota limit (100 queries/day) |

---

## 2. Step-by-Step Installation

### Step 2.1: Clone the Repository
```bash
git clone https://github.com/HDT-0103/SmishX-Paper.git
cd SmishX-Paper
```

### Step 2.2: Set Up Python Virtual Environment

You can use either Python's built-in `venv` or Conda.

**Option A: Python `venv` (Recommended for lightweight setups)**
```bash
python3 -m venv venv
source venv/bin/activate
# On Windows: venv\Scripts\activate
```

**Option B: Conda (Original author's setup)**
```bash
conda create -n SmishX python=3.9 -y
conda activate SmishX
```

### Step 2.3: Install Python Dependencies
```bash
pip install --upgrade pip
pip install -r requirements.txt
pip install pytest python-dotenv
```

### Step 2.4: Set Up Node.js Crawler (Optional for Web Screenshots)
The web screenshot module uses Puppeteer and Crawlee via `crawler.js`. If you plan to run screenshot captures:
```bash
# Verify Node and npm are available
node -v
npm -v

# Initialize crawler project structure if needed
mkdir -p crawler_proj
cp crawler.js crawler_proj/
cd crawler_proj
npm init -y
npm install crawlee puppeteer
cd ..
```

---

## 3. Configure API Credentials

1. Copy the template `.env.example` file to create your local `.env`:
   ```bash
   cp .env.example .env
   ```
2. Open `.env` in an editor and populate your credentials:
   ```dotenv
   OPENAI_API_KEY=sk-proj-yourActualOpenAiKey...
   JINA_API_KEY=jina_yourActualJinaKey...
   GOOGLE_CLOUD_API_KEY=AIzaSyYourActualGoogleKey...
   GOOGLE_SEARCH_ENGINE_ID=0123456789...
   ```
3. Verify that `.env` is ignored by Git:
   ```bash
   git status --ignored
   ```
   Ensure `.env` appears under `Ignored files` and is never committed.

---

## 4. Environment Verification

Run our standard-library environment diagnostic to verify your setup:
```bash
python scripts/check_environment.py
```

Expected diagnostic output:
- Python version confirmed $\ge 3.8$.
- Core packages detected.
- Local repository paths verified.
- Status reported for all 4 API environment variables.

---

## 5. Running Safe Smoke Tests

Execute our offline smoke test suite (does NOT make paid API calls or access external networks):
```bash
# Using pytest
pytest tests/test_smoke.py -v

# Alternatively, using Python's built-in unittest
python -m unittest tests/test_smoke.py
```

---

## 6. Running a Safe Test SMS Message

> [!CAUTION]
> Only execute this step once API keys are populated and internet access is confirmed.
> Do NOT pass live malicious URLs through non-sandboxed environments.

```python
from main import SMSPhishingDetector
from config import openai_api_key, jina_api_key, google_cloud_API_key, search_engine_ID

# Initialize detector
detector = SMSPhishingDetector(
    openai_api_key=openai_api_key,
    jina_api_key=jina_api_key,
    google_cloud_API_key=google_cloud_API_key,
    search_engine_id=search_engine_ID
)

# Test with a harmless synthetic benign SMS
test_sms = "Your doctor appointment is confirmed for tomorrow at 10:00 AM. Reply STOP to cancel."
result = detector.detect_sms_phishing(
    sms_message=test_sms,
    output_dir="analysis_output",
    enable_screenshot=False  # Disabled to skip crawler dependency
)

print(f"Phishing detected: {result}")
# Expected output for benign appointment text: False (Legitimate)
```
