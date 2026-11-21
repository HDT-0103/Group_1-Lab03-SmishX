# SmishX System Architecture

This document specifies the technical architecture of the SmishX implementation as observed in the actual codebase (`main.py`, `config.py`, `crawler.js`, and `data/dataset.csv`).

---

## 1. System Overview

SmishX is a multi-agentic pipeline designed to inspect SMS messages. Rather than relying solely on the raw string content of an SMS, it extracts candidate entities (URLs and brand names), enriches the message with live external web and domain intelligence, and feeds the combined evidence into OpenAI's GPT-4o model for Chain-of-Thought (CoT) detection and user-friendly explanation generation.

---

## 2. Component Mapping Table

| Component | Responsibility | Source File & Function | Paper Reference |
| :--- | :--- | :--- | :--- |
| **Pipeline Controller** | Orchestrates detection steps, saves JSON output | `main.py:SMSPhishingDetector.detect_sms_phishing` | SOUPS 2025 Sec 4 |
| **Configuration Manager** | Loads credentials from environment / `.env` fallback | `config.py` | SOUPS 2025 Sec 4.1 |
| **Entity Extractor** | Identifies URLs and brand mentions using JSON mode | `main.py:SMSPhishingDetector._extract_urls_and_brands` | SOUPS 2025 Sec 4.1 |
| **URL Expander & Redirect Tracer** | Resolves shortlinks and captures HTTP status history | `main.py:SMSPhishingDetector._expand_url`, `_get_redirect_chain` | SOUPS 2025 Sec 4.2 |
| **HTML Reader & Summarizer** | Extracts web text via Jina Reader, generates 500-word summary | `main.py:SMSPhishingDetector._analyze_html_content`, `_summarize_html_content` | SOUPS 2025 Sec 4.2 |
| **Domain Registrar Client** | Queries WHOIS registration, creation dates, registrar records | `main.py:SMSPhishingDetector._get_domain_info` | SOUPS 2025 Sec 4.2 |
| **Headless Screenshot Service** | Launches Puppeteer to render webpage and capture full PNG | `crawler.js:captureScreenshot` (via `main.py:_take_screenshot`) | SOUPS 2025 Sec 4.2 |
| **Visual Element Analyzer** | Base64-encodes screenshot, sends to GPT-4o Vision API | `main.py:SMSPhishingDetector._analyze_screenshot_with_gpt` | SOUPS 2025 Sec 4.2 |
| **Brand Domain Searcher** | Queries Google Programmable Search for official brand domains | `main.py:SMSPhishingDetector._google_search_brand` | SOUPS 2025 Sec 4.2 |
| **CoT Phishing Classifier** | Executes structured CoT prompt to determine legitimacy | `main.py:SMSPhishingDetector._perform_final_detection` | SOUPS 2025 Sec 4.3 |
| **Explanation Translator** | Generates 3-sentence non-technical walk-through explanation | `main.py:SMSPhishingDetector._generate_user_friendly_output` | SOUPS 2025 Sec 4.4 |
| **Evaluation Dataset** | 1,200 labeled SMS samples with ground truth and flags | `data/dataset.csv` | SOUPS 2025 Sec 5.1 |

---

## 3. End-to-End Execution Flow

The sequence diagram below models the execution flow of `SMSPhishingDetector.detect_sms_phishing`:

```mermaid
sequenceDiagram
    autonumber
    actor Caller as User / Test Script
    participant Detector as SMSPhishingDetector (main.py)
    participant OpenAI as OpenAI API (GPT-4o)
    participant Jina as Jina Reader API
    participant Google as Google Search API
    participant Puppeteer as Crawler (crawler.js)
    participant Whois as WHOIS Service

    Caller->>Detector: detect_sms_phishing(sms_message)
    Detector->>OpenAI: _extract_urls_and_brands (JSON prompt)
    OpenAI-->>Detector: {is_URL: bool, URLs: [...], is_brand: bool, brands: [...]}

    alt SMS Contains URLs
        loop For each URL
            Detector->>Detector: _expand_url & _get_redirect_chain (requests.head)
            Detector->>Jina: _analyze_html_content (GET https://r.jina.ai/{url})
            Jina-->>Detector: Plaintext HTML content
            Detector->>OpenAI: _summarize_html_content (GPT-4o)
            OpenAI-->>Detector: 500-word summary
            Detector->>Whois: _get_domain_info (whois.whois)
            Whois-->>Detector: Domain registration metadata
            Detector->>Puppeteer: _take_screenshot (node crawler.js)
            Puppeteer-->>Detector: screenshot_0.png saved
            Detector->>OpenAI: _analyze_screenshot_with_gpt (GPT-4o Vision)
            OpenAI-->>Detector: Visual element description
        end
        alt Brands Detected
            Detector->>Google: _search_brand_domains (Custom Search v1)
            Google-->>Detector: Top 5 official domains
        end
    end

    Detector->>OpenAI: _perform_final_detection (Comprehensive CoT Prompt)
    OpenAI-->>Detector: {category, rationales, brief_reason, advice}
    Detector->>OpenAI: _generate_user_friendly_output (3-sentence prompt)
    OpenAI-->>Detector: Plain language walk-through explanation
    Detector->>Detector: _save_analysis_results (analysis_output.json)
    Detector-->>Caller: Returns boolean (True=Phishing/Spam, False=Legitimate)
```

---

## 4. External Dependencies and Interfaces

1. **OpenAI Chat Completions API**:
   - Model: `gpt-4o`.
   - Used for: Entity extraction, HTML summarization, vision analysis, CoT detection, explanation generation.
   - Credentials: `OPENAI_API_KEY`.
2. **Jina Reader API**:
   - Endpoint: `https://r.jina.ai/{url}`.
   - Header: `Authorization: Bearer {JINA_API_KEY}`.
   - Function: Converts raw HTML to LLM-friendly markdown/plaintext.
3. **Google Custom Search API**:
   - Endpoint: `https://www.googleapis.com/customsearch/v1`.
   - Query Params: `key={GOOGLE_CLOUD_API_KEY}&cx={GOOGLE_SEARCH_ENGINE_ID}&q={brand_name}&num=5`.
4. **WHOIS Network Protocol**:
   - Library: `python-whois`.
   - Transport: Direct WHOIS queries over port 43.
5. **Headless Chrome / Puppeteer**:
   - Script: `crawler.js` using Crawlee.
   - Invocation: `node crawler_proj/crawler.js <url> <output_path>`.

---

## 5. Error Handling and Resiliency

The codebase contains the following observed error mitigation mechanisms:
- **URL expansion failures**: Catches `requests.RequestException` and returns `None` or original normalized URL.
- **Redirect chain failures**: Returns `"non"` when request encounters connection errors.
- **HTML fetch failures**: Falls back to static string *"There is no information known about the URL..."*.
- **WHOIS failures**: Catches exceptions and returns `"non"`.
- **Screenshot failures**: Catches `subprocess.SubprocessError` and falls back to `"non"`.
- **Detection failure fallback**: If GPT-4o call fails, returns a fail-safe conservative classification:
  `{"category": True, "brief_reason": "Analysis failed", "advice": "Exercise caution"}`.
