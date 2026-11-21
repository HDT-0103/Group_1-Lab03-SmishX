# SmishX Research Methodology

This document details the operational workflow, data processing steps, decision heuristics, and evaluation protocols of SmishX. To maintain scientific rigor during reproduction, this document strictly differentiates between what is **Reported in the paper**, what is **Observed in the source code**, and what **Requires verification**.

---

## 1. Overall Workflow and Pipeline Stages

The SmishX system executes an agentic detection and explanation pipeline that transforms a short SMS text into a comprehensive security assessment.

```mermaid
flowchart TD
    subgraph S1["Stage 1: Entity Extraction"]
        Raw["Input SMS Text"] --> Extract["LLM Entity Extraction<br/>(Extracts URLs & Brand Mentions)"]
    end

    subgraph S2["Stage 2: Multi-Source Context Gathering"]
        Extract --> HasURL{"Contains URL?"}
        HasURL -- Yes --> Redir["1. HTTP Redirect Tracing"]
        HasURL -- Yes --> Jina["2. HTML Extraction (Jina Reader)"]
        HasURL -- Yes --> Whois["3. WHOIS Domain Query"]
        HasURL -- Yes --> Crawler["4. Headless Screenshot (Puppeteer)"]
        HasURL -- Yes --> Brand["5. Brand Domain Search (Google API)"]
    end

    subgraph S3["Stage 3: Evidence Summarization"]
        Crawler --> VisLLM["Vision Analysis (GPT-4o)"]
        Jina --> HTMLSumm["HTML Summarization (GPT-4o)"]
    end

    subgraph S4["Stage 4: CoT Detection & Explanation"]
        Redir --> PromptGen["Prompt Assembly"]
        Whois --> PromptGen
        Brand --> PromptGen
        VisLLM --> PromptGen
        HTMLSumm --> PromptGen
        HasURL -- No --> PromptGen
        PromptGen --> CoT["Final Detection Reasoning (GPT-4o)<br/>Outputs: category, rationales, brief_reason, advice"]
        CoT --> Trans["User-Friendly Translator (GPT-4o)<br/>Outputs: 3-sentence plain explanation"]
    end
```

---

## 2. Distinction: Paper Claims vs. Code Observation vs. Verification

### Category A: Reported in the Paper
- SmishX achieves **98.8% detection accuracy** across the benchmark dataset.
- Explanations significantly increase user discernment between smishing and legitimate messages.
- The system achieves an **82.6 System Usability Scale (SUS)** score among 175 diverse human participants.
- The system is evaluated against conventional machine learning baselines and standard zero-shot LLM prompts.

### Category B: Observed in the Source Code (`main.py`, `crawler.js`, `config.py`)
- **Model Engine**: Every LLM call explicitly specifies `model="gpt-4o"`.
- **JSON Mode**: Entity extraction and final detection enforce `response_format={"type": "json_object"}`.
- **Sequential Context Augmentation**: Telemetry modules run sequentially inside `_analyze_urls`:
  - `_expand_url`: Issues `requests.head(..., allow_redirects=True, timeout=10)`.
  - `_get_redirect_chain`: Inspects `response.history` to log `(url, status_code)` tuples.
  - `_analyze_html_content`: Queries `https://r.jina.ai/{url}` with bearer token, truncates content to 10,000 characters, and prompts GPT-4o for a summary.
  - `_get_domain_info`: Calls `whois.whois(domain)` and stringifies the record.
  - `_analyze_screenshot`: Spawns a Node.js subprocess invoking `crawler_proj/crawler.js`, encodes the output PNG as base64, and sends it to `https://api.openai.com/v1/chat/completions` using GPT-4o vision.
  - `_search_brand_domains`: Invokes Google Custom Search API (`v1`), querying the brand string and taking top 5 links.
- **Classification Mapping**: In `detect_sms_phishing`, `category == True` denotes Phishing/Spam, while `category == False` denotes Legitimate.
- **Output Artifacts**: Saves structured results as `analysis_output.json`.

### Category C: Requires Verification (`TODO`)
- `[TODO: Confirm experimentally]` How does `main.py` handle binary classification between `spam` and `smishing`? The prompt states *"determine whether a given SMS is phishing, spam, or legitimate"* and outputs `category: True` (Phishing/Spam) vs `False` (Legitimate). Is the 98.8% accuracy measured as binary (Legitimate vs Phishing+Spam) or 3-class?
- `[TODO: Confirm experimentally]` What percentage of URLs in `data/dataset.csv` are currently active, redirected, or inactive (dead links)?
- `[TODO: Verify from paper]` What exact baselines (e.g., Random Forest, SVM, RoBERTa, vanilla GPT-4) were evaluated in Table/Section 5 of the paper?

---

## 3. Decision Heuristics Encoded in Prompts

The main prompt in `main.py:_get_detection_prompt_template()` encodes eight explicit decision rules:
1. **Disallowed Categories**: Promotion of gambling, adult content, cryptocurrency, or lotteries is immediately flagged as spam or phishing.
2. **Legitimate Organizations**: Verifiable OTP tokens, delivery notices, account updates, and appointment reminders from recognized entities are classified as legitimate.
3. **Conversational SMS**: Messages between interpersonal contacts (friends, family, colleagues) are legitimate.
4. **Legitimate Promotions (Spam)**: Commercial ads from non-impersonating companies without credential theft are flagged as spam.
5. **Smishing Red Flags**: Urgency/threat language, unverified shortlinks, requests for sensitive credentials, brand impersonation, and expired/unrelated domains.
6. **Shortened URLs & Verification Walls**: Explicit instructions acknowledging that both legitimate and malicious websites may use shorteners and robot verification walls.
7. **External Telemetry Synthesis**: Compare redirect chains, domain creation dates, and visual brand logos against official Google Search top results.
8. **Structured Output Format**: Mandatory JSON schema enforcing `brand_impersonated`, `URL`, `rationales`, `brief_reason`, `category`, and `advice`.

---

## 4. Evaluation Procedure & Metrics Definition

To reproduce the study's quantitative results, we evaluate:

### Standard Classification Metrics
Given True Positives ($TP$), False Positives ($FP$), True Negatives ($TN$), and False Negatives ($FN$):

- **Accuracy**:
  $$\text{Accuracy} = \frac{TP + TN}{TP + TN + FP + FN}$$
- **Precision**:
  $$\text{Precision} = \frac{TP}{TP + FP}$$
- **Recall (Sensitivity)**:
  $$\text{Recall} = \frac{TP}{TP + FN}$$
- **F1 Score**:
  $$\text{F1} = 2 \times \frac{\text{Precision} \times \text{Recall}}{\text{Precision} + \text{Recall}}$$

### Operational Reproduction Metrics
- **Mean Latency per Message (seconds)**: Time elapsed for external network requests + LLM calls.
- **Estimated API Cost per Run ($ USD)**: Sum of token usage for GPT-4o completions + vision inputs + Google Search queries.
- **External API Failure Rate (%)**: Frequency of WHOIS socket timeouts, Jina rate limits, or crawler navigation errors.

---

## 5. Assumptions and Limitations

1. **Deterministic Output Assumption**: LLMs are inherently non-deterministic unless temperature is set to 0.0 and pinned seed features are supported. The original code does not fix temperature or seed.
2. **Temporal URL Rot**: Web domains change rapidly. Phishing sites typically stay alive for only 24–72 hours. Thus, reproduced telemetry for historical phishing URLs will reflect defunct domain behavior rather than live phishing pages.
3. **API Version Drift**: OpenAI model updates between the 2024 paper experiments and current execution may alter reasoning patterns or sensitivity.
