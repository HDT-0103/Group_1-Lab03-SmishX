# SmishX Research Reproduction Roadmap

This document outlines the four-phase reproduction strategy for the SmishX study (*SOUPS 2025*). It provides concrete objectives, tasks, deliverables, acceptance criteria, dependencies, and tracking statuses for our research team.

---

## 1. Reproduction Phases

```mermaid
flowchart LR
    P1["Phase 1: Paper Understanding<br/>(Theory & Architecture Mapping)"] --> P2["Phase 2: Environment & Baseline<br/>(Local Setup & Smoke Test)"]
    P2 --> P3["Phase 3: Experimental Reproduction<br/>(Benchmark & Metrics)"]
    P3 --> P4["Phase 4: Analysis & Reporting<br/>(Discrepancies & Final Report)"]
```

---

### Phase 1: Paper Understanding & Scientific Mapping
- **Objective**: Thoroughly understand the paper's theoretical framework, threat model, pipeline architecture, and empirical claims.
- **Tasks**:
  1. Review the full SOUPS 2025 publication and supplementary user study materials (`UserStudy/`).
  2. Map paper claims and figures directly to `main.py` functions and prompts.
  3. Formulate reproduction hypotheses and identify potential points of divergence.
- **Deliverables**:
  - Completed [docs/paper-summary.md](paper-summary.md).
  - Completed [docs/methodology.md](methodology.md).
  - Code-to-paper component mapping table in [docs/architecture.md](architecture.md).
- **Acceptance Criteria**:
  - All research questions, contributions, and dataset specifications are documented with exact citations.
  - Ambiguous paper details are explicitly logged as `TODO: Verify from paper`.
- **Dependencies**: None.
- **Status**: **In Progress** (Core documentation established).

---

### Phase 2: Environment Readiness & Minimal Execution
- **Objective**: Establish a secure, reproducible development environment and confirm offline diagnostic and safe execution flows.
- **Tasks**:
  1. Set up standard-library diagnostic tool (`scripts/check_environment.py`).
  2. Configure template `.env.example` and update `config.py` to securely read environment variables.
  3. Author offline smoke tests (`tests/test_smoke.py`) and CI workflow (`.github/workflows/ci.yml`).
  4. Test offline dataset integrity and schema consistency for `data/dataset.csv`.
  5. Document prerequisites, Crawlee/Puppeteer setup, and known blockers.
- **Deliverables**:
  - Operational diagnostic script: `scripts/check_environment.py`.
  - Passing offline smoke test suite: `tests/test_smoke.py`.
  - Comprehensive setup and troubleshooting guides: [docs/setup-guide.md](setup-guide.md), [docs/troubleshooting.md](troubleshooting.md).
- **Acceptance Criteria**:
  - Environment checks execute cleanly without network calls.
  - Smoke tests pass without requiring real API keys.
  - No secret keys are stored in version control.
- **Dependencies**: Phase 1.
- **Status**: **In Progress** (Infrastructure in place; awaiting full API keys for live end-to-end run).

---

### Phase 3: Experimental Reproduction & Quantitative Benchmarking
- **Objective**: Reproduce the quantitative classification results reported in the paper on the 1,200 sample dataset.
- **Tasks**:
  1. Author a batch evaluation runner that reads `data/dataset.csv` and invokes `SMSPhishingDetector` with checkpoints and rate-limiting.
  2. Execute baseline run on the labeled dataset (`EXP-001`).
  3. Compute accuracy, precision, recall, and F1 score against ground truth `label`.
  4. Conduct component ablation runs (e.g., without screenshots, without brand search).
  5. Log runs using the standardized template in `experiments/templates/experiment-log.md`.
- **Deliverables**:
  - Experiment configuration manifests in `experiments/configs/`.
  - Completed experiment logs and summary JSON files in `experiments/results/`.
  - Populated experiment comparison table.
- **Acceptance Criteria**:
  - Experiments are run with logged commit hashes, dates, and package versions.
  - Reproduced metrics are compared against the paper's 98.8% accuracy.
- **Dependencies**: Phase 2, valid API keys (`OPENAI_API_KEY`, `JINA_API_KEY`, Google Custom Search credentials).
- **Status**: **Not Started** (Awaiting API credentials and batch runner implementation).

---

### Phase 4: Discrepancy Analysis, Limitations & Final Synthesis
- **Objective**: Analyze differences between reported and reproduced findings, document limitations, and synthesize reproduction insights.
- **Tasks**:
  1. Investigate discrepancies between reproduced accuracy and reported 98.8% accuracy.
  2. Measure impact of defunct URLs (link rot) in the phishing class.
  3. Assess model output sensitivity across OpenAI GPT-4o snapshot versions.
  4. Consolidate reproduction report and recommendations for future smishing XAI systems.
- **Deliverables**:
  - Comprehensive reproduction synthesis report.
  - Documented list of reproduction gaps and technical blockers.
- **Acceptance Criteria**:
  - All experimental deviations are scientifically rationalized with supporting data.
  - Final findings are reviewed by the research team.
- **Dependencies**: Phase 3.
- **Status**: **Not Started**.

---

## 2. Experiment Comparison Template

| Experiment ID | Description | Paper Result | Reproduced Result | Difference ($\Delta$) | Status |
| :--- | :--- | :---: | :---: | :---: | :---: |
| **EXP-001** | Full SmishX Pipeline on 1,200 Dataset | **98.8%** Accuracy | TBD | TBD | Not Started |
| **EXP-002** | URLs-only Subset Evaluation | TBD | TBD | TBD | Not Started |
| **EXP-003** | No-URLs Subset Evaluation | TBD | TBD | TBD | Not Started |
| **EXP-004** | Ablation: Without Web Screenshots | TBD | TBD | TBD | Not Started |
| **EXP-005** | Ablation: Without Google Brand Search | TBD | TBD | TBD | Not Started |
| **EXP-006** | Ablation: Without WHOIS Domain Info | TBD | TBD | TBD | Not Started |

*Note: All values marked TBD until verified through rigorous experimental runs.*
