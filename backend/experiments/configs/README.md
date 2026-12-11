# Experiment Configuration Specification

This document defines the schema and guidelines for authoring experiment configuration files in `experiments/configs/`.

---

## 1. Schema Overview

Experiment configurations are declarative metadata manifests stored as JSON or YAML files (e.g., `EXP-001.json`). They define the exact parameters, data split, models, and prompts used during an experimental run.

### Field Categories

- **Required**: Must be present for every recorded experiment.
- **Optional**: Included if specific conditions or ablations apply.
- **Unavailable / Not Supported**: Parameters not supported by the original implementation (clearly noted to prevent assumptions).

---

## 2. Configuration Fields Reference

| Field Name | Type | Status | Description |
| :--- | :--- | :---: | :--- |
| `experiment_id` | string | **Required** | Unique identifier (e.g., `"EXP-001"`). |
| `objective` | string | **Required** | Concise description of the hypothesis or goal. |
| `paper_reference` | string | **Required** | Specific section, table, or claim in the SOUPS 2025 paper. |
| `dataset_id` | string | **Required** | Dataset name (e.g., `"SmishX-1200"`). |
| `dataset_path` | string | **Required** | Relative path to dataset (e.g., `"data/dataset.csv"`). |
| `dataset_hash` | string | **Required** | SHA-256 checksum of the dataset file at execution time. |
| `dataset_split` | string | **Required** | Subset or split used (e.g., `"full_1200"`, `"urls_only"`, `"no_urls"`). |
| `model_id` | string | **Required** | Model name (original implementation uses `"gpt-4o"`). |
| `model_snapshot` | string | **Optional** | Specific OpenAI snapshot date if pinned (e.g., `"gpt-4o-2024-05-13"`). |
| `prompt_version` | string | **Required** | Identifier or SHA-256 hash of detection prompt templates in `main.py`. |
| `components` | object | **Required** | Flags: `redirect_chain`, `brand_search`, `screenshot`, `html_content`, `domain_info`. |
| `temperature` | float | **Optional** | Sampling temperature (note: original code uses OpenAI default `1.0`). |
| `num_runs` | integer | **Required** | Number of repetitions per sample (typically `1`). |
| `random_seed` | integer | **Optional** | Seed if deterministic sampling is active (note: LLM reproducibility can vary). |
| `timeout_seconds` | integer | **Optional** | HTTP timeout for external web queries (e.g., `10`). |
| `metrics` | list | **Required** | Target metrics to compute: `["accuracy", "precision", "recall", "f1"]`. |
| `output_files` | list | **Required** | Destination result paths in `experiments/results/`. |

> [!NOTE]
> **Unavailable / Unsupported Settings**:
> In the original `main.py`, temperature and top-p are not explicitly passed to `self.openai_client.chat.completions.create` (default OpenAI API defaults apply). Temperature tuning requires explicit wrapper parameters if tested in future phases.

---

## 3. Example Configuration (`EXP-001-example.json`)

```json
{
  "experiment_id": "EXP-001",
  "objective": "Reproduce baseline SMS phishing detection accuracy on full 1,200 sample dataset",
  "paper_reference": "SOUPS 2025 Section 5 (System Evaluation)",
  "dataset": {
    "id": "SmishX-1200",
    "path": "data/dataset.csv",
    "hash_sha256": "TODO: Compute at execution",
    "split": "full_1200",
    "sample_count": 1200
  },
  "model": {
    "provider": "OpenAI",
    "model_id": "gpt-4o",
    "snapshot": "gpt-4o-latest",
    "temperature": "default"
  },
  "prompts": {
    "extraction_prompt": "v1.0 (main.py:_get_url_extraction_prompt)",
    "detection_prompt": "v1.0 (main.py:_get_detection_prompt_template)",
    "user_friendly_prompt": "v1.0 (main.py:_get_user_friendly_prompt)"
  },
  "components": {
    "enable_redirect_chain": true,
    "enable_brand_search": true,
    "enable_screenshot": true,
    "enable_html_content": true,
    "enable_domain_info": true
  },
  "execution": {
    "num_runs": 1,
    "random_seed": null,
    "timeout_seconds": 10
  },
  "evaluation": {
    "metrics": ["accuracy", "precision", "recall", "f1_score", "confusion_matrix"],
    "expected_outputs": [
      "experiments/results/EXP-001-log.md",
      "experiments/results/EXP-001-summary.json"
    ]
  }
}
```
