---
name: "Experiment Run"
about: "Track the plan, execution, and evaluation of a benchmark experiment"
title: "[EXP]: "
labels: ["experiment", "evaluation"]
assignees: ""
---

### 1. Experiment ID
<!-- Standardized format: EXP-XXX (e.g., EXP-001) -->

### 2. Research Hypothesis / Objective
<!-- What are you testing or measuring? -->

### 3. Paper Reference
<!-- Specific claim, table, or figure in SOUPS 2025 paper -->

### 4. Dataset
<!-- Specify dataset path, split, and sample count (e.g., data/dataset.csv, full 1200) -->

### 5. Model & Configuration
- **Model**: `gpt-4o`
- **Config file**: `experiments/configs/EXP-XXX.json`
- **Active Components**: Redirects / Brand Search / Screenshots / HTML / WHOIS

### 6. Target Evaluation Metrics
<!-- e.g., Accuracy, Precision, Recall, F1 Score, Execution Time, API Cost -->

### 7. Execution Steps
1. Checkout target branch or commit.
2. Verify environment with `python scripts/check_environment.py`.
3. Run experiment command.
4. Record results into experiment log.

### 8. Expected Deliverables
- [ ] Experiment config in `experiments/configs/EXP-XXX.json`
- [ ] Completed log in `experiments/results/EXP-XXX-log.md`
- [ ] Summary metrics table in PR description

### 9. Results Location
<!-- Path where evaluation metrics are stored: e.g., experiments/results/EXP-XXX-summary.json -->

### 10. Acceptance Criteria
- [ ] All runs documented with reproducible commands and git commit hash.
- [ ] Reproduced metrics compared against paper reported numbers.
- [ ] Discrepancies and limitations analyzed and recorded.
- [ ] No large raw files or credentials checked into git.
