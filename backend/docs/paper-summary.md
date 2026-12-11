# Paper Summary: Can You Walk Me Through It? Explainable SMS-Phishing Detection Using LLM-Based Agents

---

## 1. Paper Metadata

- **Title**: Can You Walk Me Through It? Explainable SMS-Phishing Detection Using LLM-Based Agents
- **Authors**: Yizhu Wang, Haoyu Zhai, Chenkai Wang, Qingying Hao, Nick A. Cohen, Roopa Foulger, Jonathan A. Handler, Gang Wang
- **Venue**: Proceedings of the 2025 Symposium on Usable Privacy and Security (SOUPS 2025)
- **Publisher**: USENIX Association
- **Year**: 2025
- **Paper URL**: [USENIX SOUPS 2025 Presentation](https://www.usenix.org/conference/soups2025/presentation/wang-yizhu)
- **Original Code Repository**: [https://github.com/yizhu-joy/SmishX](https://github.com/yizhu-joy/SmishX)
- **Reproduction Repository**: [https://github.com/HDT-0103/SmishX-Paper](https://github.com/HDT-0103/SmishX-Paper)

---

## 2. Research Problem

SMS phishing (*smishing*) poses an escalating cybersecurity threat to mobile device users worldwide, resulting in hundreds of millions of dollars in financial fraud annually—with older adults and non-technical populations being disproportionately victimized. 

However, detecting and mitigating smishing involves two fundamental challenges:
1. **The Context Constraint of SMS**: Unlike emails or web pages, SMS messages are brief, often text-constrained to 160 characters, and frequently use shortened URLs (e.g., `bit.ly`, `dik.si`). The text alone typically contains insufficient intrinsic signal for static classification algorithms.
2. **The Explanation Black-Box Gap**: Conventional automated smishing filters provide binary labels (Block / Allow) or generic warnings ("Warning: Potential Phishing"). Lay users who do not understand *why* a message is malicious frequently ignore or override these alerts, leading to successful credential harvesting or financial compromise.

---

## 3. Motivation

Rather than providing another opaque classifier, security systems should function as **explainable AI (XAI) assistants** that can *"walk the user through"* the underlying evidence. By pairing robust multi-source telemetry with LLM Chain-of-Thought (CoT) reasoning, a system can articulate specific threat indicators (such as brand impersonation, domain age anomalies, or deceptive landing page elements) in conversational, empathetic, and easily digestible language.

---

## 4. Research Objectives & Questions

The paper investigates three primary research questions:
- **RQ1 (Detection Efficacy)**: Can an LLM-based agent system achieve state-of-the-art smishing detection accuracy by dynamically augmenting short SMS texts with external environmental context?
- **RQ2 (Explanation Fidelity & Usability)**: How effective are LLM-generated explanations in helping non-technical users accurately discern smishing messages from legitimate communications?
- **RQ3 (Human-AI Alignment)**: What factors cause users to agree or disagree with the AI agent's determination, and how does explainability influence user trust and subjective workload?

---

## 5. Main Contributions

1. **SmishX System Architecture**: An agentic detection pipeline that automatically extracts entities (URLs and brand mentions), retrieves external contextual telemetry (HTTP redirect chains, Google brand search results, HTML plaintext via Jina Reader, WHOIS domain registration records, and live webpage screenshots via Puppeteer), and executes Chain-of-Thought reasoning.
2. **Explainable Output Generation**: A dual-level explanation mechanism producing:
   - Technical rationales and structured advice for forensic evaluation.
   - Concise, layperson-friendly 3-sentence walk-through explanations designed for mobile notifications.
3. **Curated & Re-labeled Dataset**: A benchmark dataset of 1,200 manually re-labeled SMS messages categorized into `smishing`, `spam`, and `legitimate`, annotated with URL, email, and phone number presence.
4. **Comprehensive Human-Subject Evaluation**: An empirical user study ($N = 175$) evaluating explanation efficacy, qualitative user feedback codebooks, and usability scoring (achieving a System Usability Scale score of 82.6).

---

## 6. Proposed Approach Overview

```mermaid
flowchart TD
    SMS["Raw SMS Message"] --> Extraction["Entity Extraction (GPT-4o)<br/>- Extract URLs & Brand Mentions"]
    Extraction --> URLCheck{"Contains URL?"}
    
    URLCheck -- Yes --> ExtTelemetry["External Context Gathering:<br/>1. HTTP Redirect Chain (requests)<br/>2. HTML Content (Jina Reader API)<br/>3. Domain WHOIS Info (python-whois)<br/>4. Live Web Screenshot (Puppeteer)<br/>5. Brand Domain Lookup (Google Search API)"]
    URLCheck -- No --> PromptBuilder["Detection Prompt Assembly"]
    
    ExtTelemetry --> Vision["GPT-4o Vision<br/>(Analyze Screenshot)"]
    ExtTelemetry --> TextSummary["GPT-4o Summary<br/>(Summarize HTML)"]
    
    Vision --> PromptBuilder
    TextSummary --> PromptBuilder
    
    PromptBuilder --> CoT["Final Detection (GPT-4o)<br/>- Chain-of-Thought Reasoning<br/>- Phishing / Legitimate Decision"]
    CoT --> UserFriendly["User-Friendly Translation (GPT-4o)<br/>3-sentence concise layperson explanation"]
```

---

## 7. Dataset Details

The dataset provided in `data/dataset.csv` contains **1,200 labeled SMS samples**:

| Class Label | Sample Count | Percentage | URL Present (`if_URL=1`) | No URL (`if_URL=0`) |
| :--- | :---: | :---: | :---: | :---: |
| **Legitimate** | 622 | 51.8% | *[TODO: Verify exact subset]* | *[TODO: Verify exact subset]* |
| **Spam** | 319 | 26.6% | *[TODO: Verify exact subset]* | *[TODO: Verify exact subset]* |
| **Smishing** | 259 | 21.6% | *[TODO: Verify exact subset]* | *[TODO: Verify exact subset]* |
| **Total** | **1,200** | **100.0%** | *TBD* | *TBD* |

Additional features annotated in the dataset:
- `if_URL`: Binary indicator (0 or 1).
- `if_phone`: Binary indicator for phone number presence.
- `if_email`: Binary indicator for email address presence.

---

## 8. Evaluation Methodology

The paper evaluates SmishX along two axes:
1. **Automated Classification Benchmarking**:
   - Compared SmishX against baseline machine learning models and standard zero-shot LLM prompts.
   - Evaluated accuracy, precision, recall, and F1-score across all 1,200 samples.
2. **User Study ($N = 175$)**:
   - Recruited diverse participants across age cohorts via Prolific.
   - Evaluated participant accuracy before and after exposure to SmishX explanations.
   - Assessed System Usability Scale (SUS) and conducted qualitative coding of user disagreements and feedback.

---

## 9. Key Reported Results

| Metric / Dimension | Paper-Reported Value | Source / Reference |
| :--- | :---: | :--- |
| **Overall Detection Accuracy** | **98.8%** | SOUPS 2025 Paper Section 5 |
| **System Usability Scale (SUS)** | **82.6** (Grade A, "Excellent") | SOUPS 2025 Paper Section 6 |
| **User Study Participants** | **175** | SOUPS 2025 User Study |
| **Baseline Comparisons** | Outperformed traditional baselines | *[TODO: Extract exact baseline numbers from paper text]* |

---

## 10. Limitations Acknowledged in the Paper

1. **Dependence on Live External Infrastructure**: SmishX requires querying live web endpoints (WHOIS, redirects, Jina, Google Search). If a phishing domain has already been taken down (404/DNS resolution failure), some telemetry cannot be collected.
2. **API Latency and Operating Costs**: Running multiple LLM calls (extraction, HTML summary, vision screenshot analysis, CoT detection, and user-friendly formatting) incurs non-trivial latency (several seconds per message) and API token costs.
3. **CAPTCHA / Robot Verification Walls**: Malicious websites behind Cloudflare Turnstile or reCAPTCHA can obstruct crawler screenshotting and text scraping.
4. **Human-AI Disagreements**: Certain edge cases (such as aggressive commercial spam vs. true smishing) still cause user confusion or disagreement with the AI's classification.

---

## 11. Open Questions for Reproduction Team

- [ ] *Prompt Sensitivity*: Does model performance degrade if testing with different OpenAI model snapshots (e.g., newer `gpt-4o` updates vs. original 2024 checkpoints)?
- [ ] *Live URL Rot*: How many of the URLs present in `data/dataset.csv` are still alive today, and how does dead URL rate affect reproduced accuracy?
- [ ] *Cost Analysis*: What is the average dollar cost per SMS analysis run with the current OpenAI API pricing?
