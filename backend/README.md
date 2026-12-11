# SmishX Paper Reproduction

[![CI Workflow](https://github.com/HDT-0103/SmishX-Paper/actions/workflows/ci.yml/badge.svg)](https://github.com/HDT-0103/SmishX-Paper/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Python 3.9 | 3.10](https://img.shields.io/badge/Python-3.9%20%7C%203.10-green.svg)](docs/setup-guide.md)

This repository hosts the independent research reproduction project for the paper:  
**"Can You Walk Me Through It? Explainable SMS-Phishing Detection Using LLM-Based Agents"**  
Published in the *Proceedings of the 2025 Symposium on Usable Privacy and Security (SOUPS 2025)*, USENIX Association.

- **Original Authors**: Yizhu Wang, Haoyu Zhai, Chenkai Wang, Qingying Hao, Nick A. Cohen, Roopa Foulger, Jonathan A. Handler, Gang Wang
- **Paper Link**: [USENIX SOUPS 2025 Presentation](https://www.usenix.org/conference/soups2025/presentation/wang-yizhu)
- **Original Repository**: [https://github.com/yizhu-joy/SmishX](https://github.com/yizhu-joy/SmishX)
- **Reproduction Repository**: [https://github.com/HDT-0103/SmishX-Paper](https://github.com/HDT-0103/SmishX-Paper)

---

## 1. Project Overview & Scope

SMS phishing (*smishing*) is a growing cybersecurity challenge where malicious actors exploit short, text-constrained messages to deceive users into credential theft or malware download. Traditional detectors provide opaque binary warnings (phishing vs. legitimate) that lay users often ignore or misunderstand.

**SmishX** addresses this by using LLM-based agents to:
1. Dynamically gather multi-source external telemetry (HTTP redirects, Jina HTML content, WHOIS registration, Google brand search, and Puppeteer webpage screenshots).
2. Perform Chain-of-Thought (CoT) reasoning to accurately detect smishing and spam.
3. Translate technical security indicators into plain-language, 3-sentence walk-through explanations for end users.

> [!NOTE]
> **Research Reproduction Notice**:  
> The original SmishX methodology, prompts, and labeled dataset were authored by Yizhu Wang et al. (SOUPS 2025). This repository is dedicated to verifying, benchmarking, and independently reproducing those experimental claims, documenting reproducibility gaps, and preparing collaboration infrastructure for our university research group.

---

## 2. Research Objectives

1. **Understand Detection Architecture**: Analyze the agentic workflow combining multi-source web intelligence with LLM reasoning.
2. **Reproduce Original Implementation**: Validate that the pipeline runs faithfully on modern Python and Node.js environments.
3. **Reproduce Reported Experiments**: Benchmark SmishX on the 1,200 curated SMS messages and evaluate reported detection accuracy (98.8%).
4. **Compare Obtained Results with Paper Claims**: Systematically record discrepancies, link rot effects, and model version variations.
5. **Document Limitations**: Analyze cost, latency, web verification walls, and human-AI disagreement patterns.

---

## 3. Repository Structure

```text
SmishX-Paper/
├── README.md                      # Main project entry point (this file)
├── CONTRIBUTING.md                # Collaboration and research integrity guidelines
├── LICENSE                        # Repository license
├── .gitignore                     # Git exclusion rules (prevents credential leaks)
├── .env.example                   # Environment variable template
├── requirements.txt               # Python package dependencies
├── config.py                      # Configuration loader (supports .env and os.getenv)
├── main.py                        # Core SmishX detection system and agent logic
├── crawler.js                     # Puppeteer script for webpage screenshots
│
├── data/                          # Benchmark dataset
│   └── dataset.csv                # 1,200 manually re-labeled SMS messages
│
├── UserStudy/                     # User study instruments and qualitative materials
│   ├── UserStudyMaterials.md      # Questionnaire prompts, messages, and explanations
│   ├── UserStudyCodebook.md       # Qualitative codebooks for open-text user feedback
│   ├── UserStudyWorkflow.pdf      # Detailed user study experimental workflow
│   └── img/                       # User study illustration assets
│
├── docs/                          # In-depth technical and scientific documentation
│   ├── README.md                  # Documentation index & recommended reading order
│   ├── paper-summary.md           # Paper metadata, problem statement, and key findings
│   ├── methodology.md             # Theoretical vs. implemented workflow analysis
│   ├── architecture.md            # Component breakdown, Mermaid flow, and APIs
│   ├── reproduction-plan.md       # 4-phase reproduction roadmap and comparison tables
│   ├── setup-guide.md             # Comprehensive environment setup walkthrough
│   └── troubleshooting.md         # Diagnostic matrix for common runtime issues
│
├── experiments/                   # Experimentation and benchmark management
│   ├── README.md                  # Experimentation policies and conventions
│   ├── configs/                   # Declarative experiment manifests
│   │   └── README.md              # Configuration schema specification
│   ├── results/                   # Evaluation logs and summary metrics
│   │   └── .gitkeep               # Git anchor
│   └── templates/                 # Standardized run templates
│       └── experiment-log.md      # Reusable experiment run log
│
├── scripts/                       # Maintenance and diagnostic utilities
│   └── check_environment.py       # Standard-library offline environment diagnostic
│
├── tests/                         # Smoke and regression tests
│   └── test_smoke.py              # Offline smoke tests (pytest / unittest)
│
└── .github/                       # GitHub collaborative automation
    ├── ISSUE_TEMPLATE/            # Standardized issue templates
    │   ├── paper-reading.md       # Paper section reading task
    │   ├── reproduction-task.md   # Pipeline reproduction task
    │   ├── experiment.md          # Benchmark experiment tracking
    │   └── bug-report.md          # Bug report
    ├── PULL_REQUEST_TEMPLATE.md   # PR template with reproducibility checklist
    └── workflows/
        └── ci.yml                 # Automated linting and smoke test CI
```

---

## 4. Quick Start

### Prerequisites
- **Python**: 3.9 or 3.10 (recommended)
- **Node.js**: v16+ & npm (required only if running live webpage screenshot capture)
- **API Keys**: OpenAI (`OPENAI_API_KEY`), Jina Reader (`JINA_API_KEY`), Google Custom Search (`GOOGLE_CLOUD_API_KEY`, `GOOGLE_SEARCH_ENGINE_ID`)

### 1. Clone & Set Up Python Environment
```bash
git clone https://github.com/HDT-0103/SmishX-Paper.git
cd SmishX-Paper

# Create virtual environment
python3 -m venv venv
source venv/bin/activate

# Install dependencies
pip install -r requirements.txt
pip install pytest python-dotenv
```

### 2. Configure API Credentials
```bash
cp .env.example .env
# Edit .env and supply your API keys
```

### 3. Run Offline Diagnostic & Smoke Tests
```bash
# Verify environment and configuration
python scripts/check_environment.py

# Run offline smoke tests
python -m unittest tests/test_smoke.py
```

### 4. Basic Detection Example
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

# Analyze a sample message
sms_message = "Your package is ready for delivery. Confirm address: https://suspicious-link.com"
result = detector.detect_sms_phishing(sms_message, output_dir="analysis_output", enable_screenshot=False)

print(f"Phishing detected: {result}")
# True: Phishing / Spam | False: Legitimate
```

---

## 5. Reproduction Status Checklist

The checklist below tracks scientific reproduction progress across the project milestones:

- [ ] Paper reviewed and key claims extracted ([docs/paper-summary.md](docs/paper-summary.md))
- [ ] Architecture analyzed and mapped to code ([docs/architecture.md](docs/architecture.md))
- [ ] Environment configured and diagnostic passing ([scripts/check_environment.py](scripts/check_environment.py))
- [ ] Original code executed successfully on single test case
- [ ] Dataset validated for integrity and distribution ([data/dataset.csv](data/dataset.csv))
- [ ] Baseline reproduced on full dataset (`EXP-001`)
- [ ] Evaluation metrics reproduced (Accuracy, Precision, Recall, F1)
- [ ] Results compared with paper-reported 98.8% accuracy
- [ ] Reproduction gaps, link rot, and limitations documented

> [!IMPORTANT]
> In accordance with our research integrity rules, items remain unchecked until verified with reproducible logs in `experiments/results/`.

---

## 6. Team Collaboration & Workflow

We use an issue-driven, peer-reviewed workflow:

- **Branch Naming**: `docs/*`, `feat/*`, `fix/*`, `exp/*`, `chore/*`
- **Commit Format**: Conventional commits (e.g., `exp: add baseline experiment configuration`)
- **Review Requirement**: All changes require a Pull Request reviewed by at least one teammate.
- **Detailed Guidelines**: See [CONTRIBUTING.md](CONTRIBUTING.md).

---

## 7. Documentation Index

For in-depth details, explore our documentation hub:

- 📖 **[Documentation Index](docs/README.md)**: Full navigation guide and reading order.
- 📄 **[Paper Summary](docs/paper-summary.md)**: SOUPS 2025 paper background, claims, and findings.
- 🔬 **[Research Methodology](docs/methodology.md)**: CoT prompts, telemetry steps, and metrics.
- 🏗️ **[System Architecture](docs/architecture.md)**: Component mapping, Mermaid diagram, and APIs.
- 🗺️ **[Reproduction Roadmap](docs/reproduction-plan.md)**: 4-phase plan, milestones, and comparison tables.
- ⚙️ **[Development Setup](docs/setup-guide.md)**: Virtualenv, Node.js crawler, and test execution.
- 🛠️ **[Troubleshooting](docs/troubleshooting.md)**: Solutions for common runtime errors and limits.

---

## 8. Citation & References

If using this implementation or reproduction materials, please cite the original study:

```bibtex
@inproceedings{smishx2025wang,
  author    = {Yizhu Wang and Haoyu Zhai and Chenkai Wang and Qingying Hao and Nick A. Cohen and Roopa Foulger and Jonathan A. Handler and Gang Wang},
  title     = {Can You Walk Me Through It? Explainable SMS-Phishing Detection Using LLM-Based Agents},
  booktitle = {Proceedings of the 2025 Symposium on Usable Privacy and Security (SOUPS)},
  year      = {2025},
  publisher = {USENIX Association}
}
```
