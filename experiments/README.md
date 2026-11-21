# Experiments Management Guide

This directory manages all experimental runs, benchmark configurations, and evaluation logs for the SmishX research reproduction project.

---

## 1. Directory Structure

```text
experiments/
├── README.md               # This document (guidelines and policies)
├── configs/                # Experiment configuration manifests (YAML/JSON/Markdown)
│   └── README.md           # Schema specification for experiment configs
├── results/                # Recorded evaluation logs, summary metrics, and tables
│   └── .gitkeep            # Tracks folder in Git
└── templates/              # Standardized templates for logging runs
    └── experiment-log.md   # Template for capturing individual experimental runs
```

---

## 2. Experiment Identification & Naming Conventions

All experiments conducted within this reproduction study must use a standardized identifier:

- **Format**: `EXP-<NNN>` (e.g., `EXP-001`, `EXP-002`, `EXP-010`).
- **Sub-runs / Ablations**: Append suffix identifiers when running component ablations or sensitivity checks:
  - `EXP-001-baseline`: Full SmishX pipeline on test split.
  - `EXP-001-no-screenshot`: Pipeline without Puppeteer screenshot module (`enable_screenshot=False`).
  - `EXP-001-no-brand`: Pipeline without Google brand search (`enable_brand_search=False`).
  - `EXP-001-no-redirect`: Pipeline without redirect chain analysis (`enable_redirect_chain=False`).

---

## 3. How to Configure and Run an Experiment

1. **Review Configuration Schema**: Read [experiments/configs/README.md](configs/README.md) for required and optional experiment parameters.
2. **Create Configuration**: Define an experiment specification in `experiments/configs/EXP-<NNN>.json` (or `.yaml`).
3. **Record in Experiment Log**: Copy [experiments/templates/experiment-log.md](templates/experiment-log.md) to `experiments/results/EXP-<NNN>-log.md`.
4. **Environment Check**: Run `python scripts/check_environment.py` prior to execution to verify dependencies and API keys.
5. **Run the Experiment**: Execute the reproduction script or runner with recorded parameters and seeds.
6. **Log Metrics**: Document execution time, API calls/costs, accuracy, precision, recall, and F1 score into the log file.

---

## 4. Git Commit Policy for Experiment Artifacts

To prevent repository bloat and credential exposure, adhere strictly to the following commit rules:

| Artifact Type | Example | Commit to Git? | Rationale |
| :--- | :--- | :---: | :--- |
| **Config Manifests** | `experiments/configs/EXP-001.json` | **YES** | Essential for reproducibility |
| **Experiment Logs** | `experiments/results/EXP-001-log.md` | **YES** | Core scientific record of reproduction |
| **Summary Metrics** | `experiments/results/EXP-001-summary.json` | **YES** | Small, structured evaluation summaries |
| **Raw HTML / Text dumps** | `output/*.html`, `raw_dumps/` | **NO** | Large, non-deterministic web scrapes |
| **Screenshots** | `output/*.png`, `screenshots/` | **NO** | Large binary files; store summaries in log |
| **API Keys / Secrets** | `.env`, `credentials.json` | **NEVER** | Security violation |

---

## 5. Comparison with Paper-Reported Results

SmishX reported the following key benchmark performance metrics in the SOUPS 2025 publication:

- **Overall Detection Accuracy**: 98.8% (on the 1,200 labeled SMS dataset).
- **User Study Usability**: System Usability Scale (SUS) score of 82.6 ($N = 175$).
- **Baseline Models**: Traditional feature-based or standard LLM zero-shot baselines *(TODO: Verify exact baseline figures from paper text)*.

When logging reproduction outcomes, always compare reproduced metrics side-by-side with paper claims in `experiments/results/EXP-<NNN>-log.md`. Any divergence $> 2.0\%$ must be investigated for model version drift (e.g., changes between GPT-4o snapshot dates) or web environment variations (e.g., defunct URLs or altered redirect responses).
