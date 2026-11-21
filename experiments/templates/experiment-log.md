# Experiment Log: [EXP-XXX] - [Title]

## 1. Metadata

- **Experiment ID**: EXP-XXX
- **Title**: [Concise descriptive title]
- **Objective**: [What scientific question or reproduction target does this run address?]
- **Paper Reference**: [Section / Table / Claim in SOUPS 2025 paper]
- **Date**: YYYY-MM-DD
- **Researcher**: [Name / GitHub handle]
- **Git Commit Hash**: [Full 40-character SHA-1 commit hash]

---

## 2. Environment

- **Operating System**: [e.g., macOS Sonoma 14.5 / Ubuntu 22.04 LTS]
- **Python Version**: [e.g., Python 3.10.19]
- **Node.js Version**: [e.g., v22.21.0 (npm 11.6.4) or N/A]
- **Core Dependencies**:
  - `openai`: [Installed version]
  - `requests`: [Installed version]
  - `python-whois`: [Installed version]
- **External APIs / Models**:
  - OpenAI GPT-4o (Snapshot: `gpt-4o-...` or latest)
  - Jina Reader API (`https://r.jina.ai/`)
  - Google Custom Search JSON API

---

## 3. Dataset

- **Source**: `data/dataset.csv`
- **Version / Tag**: [e.g., original commit 979c2bf]
- **Number of Samples**: [e.g., 1,200 total or subset evaluated]
- **Split / Filter**: [e.g., Full 1200 / URLs only (N=xxx) / No-URLs (N=xxx)]
- **SHA-256 Checksum**: [Checksum of the dataset file at run time]

---

## 4. Configuration

- **Configuration File**: `experiments/configs/EXP-XXX.json`
- **Model**: `gpt-4o`
- **Prompt Versions**:
  - URL Extraction: `main.py:_get_url_extraction_prompt()`
  - Detection Prompt: `main.py:_get_detection_prompt_template()`
  - User-Friendly Prompt: `main.py:_get_user_friendly_prompt()`
- **Pipeline Components Active**:
  - Redirect Chain: `[Yes / No]`
  - Brand Domain Search: `[Yes / No]`
  - Webpage Screenshot: `[Yes / No]`
  - HTML Plaintext Content: `[Yes / No]`
  - WHOIS Domain Info: `[Yes / No]`
- **Parameters**:
  - Temperature: [Default / N/A]
  - Random Seed: [e.g., 42 or None]
  - Request Timeout: [e.g., 10s]

---

## 5. Execution

- **Execution Command**:
  ```bash
  python -m ...
  ```
- **Start Time**: YYYY-MM-DD HH:MM:SS (UTC)
- **End Time**: YYYY-MM-DD HH:MM:SS (UTC)
- **Duration**: [e.g., 42m 15s]
- **Number of Runs / Passes**: 1
- **Failures / Retries / Rate Limits**: [e.g., 2 Jina API timeouts retried, 0 OpenAI rate limits]

---

## 6. Results

| Metric | Target Value (Paper) | Observed Value (Reproduced) | Difference ($\Delta$) | Status |
| :--- | :---: | :---: | :---: | :---: |
| **Accuracy** | 98.8% | TBD | TBD | Not Run |
| **Precision** | TBD | TBD | TBD | Not Run |
| **Recall** | TBD | TBD | TBD | Not Run |
| **F1 Score** | TBD | TBD | TBD | Not Run |
| **Runtime / Sample** | TBD | TBD | TBD | Not Run |
| **API Cost (USD)** | TBD | TBD | TBD | Not Run |

*Use N/A for metrics that do not apply to this specific run.*

---

## 7. Comparison With Paper

- **Summary of Findings**: [How closely do the reproduced results match the paper's reported values?]
- **Discrepancy Analysis**: [If differences exist, are they due to live web changes, expired domains, or LLM version differences?]

---

## 8. Unexpected Behavior & Edge Cases

- [Document any unexpected crashes, parsing errors, hallucinated URLs, or non-JSON model outputs observed.]

---

## 9. Limitations

- [Document methodological or operational constraints encountered during this run.]

---

## 10. Reproduction Instructions

To reproduce this exact run:
```bash
# 1. Checkout commit
git checkout <commit_hash>

# 2. Check environment
python scripts/check_environment.py

# 3. Execute experiment
# [Insert exact reproducible CLI invocation here]
```

---

## 11. Next Steps

1. [Action item 1]
2. [Action item 2]
