# SmishX Troubleshooting Guide

This guide compiles confirmed technical issues, potential configuration traps, and diagnostic steps for the SmishX reproduction environment.

---

## 1. Quick Diagnostic Checklist

When encountering errors, always run this standard diagnostic command first:
```bash
python scripts/check_environment.py
```

---

## 2. Troubleshooting Matrix

| Category | Problem & Symptoms | Possible Cause | Fix | Verification |
| :--- | :--- | :--- | :--- | :--- |
| **Environment Variables** | `AuthenticationError: Incorrect API key provided` | `OPENAI_API_KEY` is unset or contains default placeholder string | Copy `.env.example` to `.env`, set valid API key, or export `OPENAI_API_KEY=sk-...` | Run `python scripts/check_environment.py` and verify `[SET]` status |
| **Dependencies** | `ModuleNotFoundError: No module named 'whois'` | Package name on PyPI is `python-whois`, but imported as `whois` | Run `pip install python-whois` (not `pip install whois`) | Run `python -c "import whois; print(whois.__file__)"` |
| **Dependencies** | `ModuleNotFoundError: No module named 'dotenv'` | `python-dotenv` not installed; `.env` file not automatically loaded | Run `pip install python-dotenv` or export environment variables in shell | Run `python -c "import dotenv; print('OK')"` |
| **Puppeteer / Crawler** | `Error launching Puppeteer: Chromium revision is not downloaded` | Puppeteer failed to download Chromium or missing system libraries | In `crawler_proj/`, run `npx puppeteer browsers install chrome` | Run `node crawler_proj/crawler.js https://example.com test.png` |
| **Crawler Path** | `FileNotFoundError: crawler_proj/crawler.js not found` | Subprocess in `main.py` hardcodes relative path `crawler_proj/crawler.js` | Create folder `crawler_proj` and place `crawler.js` inside it: `mkdir -p crawler_proj && cp crawler.js crawler_proj/` | Check `ls -l crawler_proj/crawler.js` |
| **Google Search API** | `HttpError 400: Custom Search API has not been used... or it is disabled` | Google Cloud API key valid but Custom Search API is disabled in GCP console | Enable "Custom Search API" in GCP Console and link Search Engine ID | Run a test curl request to `googleapis.com/customsearch/v1` |
| **Google Search Quota** | `HttpError 429: Quota exceeded for quota metric 'Queries'` | Exceeded free tier limit of 100 queries/day | Use caching for brand search or disable with `enable_brand_search=False` | Inspect query count in Google Cloud Console metrics |
| **Jina Reader API** | `429 Too Many Requests` or slow HTML extraction | Jina free reader token rate-limited or transient downtime | Check Jina API balance; fallback handled gracefully by code | Check if `URL_content` falls back to error string without crash |
| **Dataset Loading** | `FileNotFoundError: [Errno 2] No such file or directory: 'data/dataset.csv'` | Script executed from a subdirectory rather than the repository root | Always run commands from the repository root: `cd /path/to/SmishX-Paper` | Run `python -c "import os; assert os.path.exists('data/dataset.csv')"` |
| **JSON Output Parsing** | `json.decoder.JSONDecodeError` during `_extract_urls_and_brands` | GPT-4o returned conversational markdown or text outside JSON object | Method uses `_clean_json_response` and `response_format={"type": "json_object"}`. If model fails, check raw response | Run unit test for `_clean_json_response` in `tests/test_smoke.py` |
| **WHOIS Network Limits** | Socket timeout or `whois.parser.PywhoisError: No match for domain` | WHOIS port 43 blocked by university/corporate firewall, or domain unregistered | Handled gracefully in `main.py` with `"non"` fallback. Ensure port 43 outbound is open | Test via `whois google.com` in system terminal |

---

## 3. Disabling Costly or Failing Telemetry During Testing

The `detect_sms_phishing` method provides modular boolean flags. If a specific external service is unavailable or rate-limited, you can selectively deactivate it during debugging:

```python
result = detector.detect_sms_phishing(
    sms_message=test_sms,
    output_dir="output",
    enable_redirect_chain=True,
    enable_brand_search=False,  # Skip Google Search API
    enable_screenshot=False,    # Skip Puppeteer crawler
    enable_html_content=True,
    enable_domain_info=False    # Skip WHOIS port 43 queries
)
```
