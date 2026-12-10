"""Lab03: metrics of the group's SmishX benchmark runs -> aggregate research.json.

Reads the per-message JSONL written by ``experiments/run_benchmark.py`` (SmishX-Code, branch
Tri_Test_Models) plus the paper's ``data/dataset.csv``. Scoring follows that branch's
``experiments/evaluate.py``: positive = smishing or spam, ``category`` is a bool or the string
"True"/"False", anything else is counted as unparsed and not scored.

No SMS text, model explanation or file path is written to the export.

    python backend/scripts/lab03_metrics.py gemma3_12b.jsonl qwen3-vl_8b-instruct.jsonl \
        --dataset <SmishX-Code>/data/dataset.csv --reviewed-by "<name>" --reviewed-at 2026-12-08 \
        --out backend/research_release/lab03/research.json
"""

import argparse
import csv
import hashlib
import json
import re
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.research_contracts import ResearchArtifact  # noqa: E402

LEGIT, MALICIOUS = "Legitimate", "Malicious"
COMMIT = "04ba7b50db52abef6c3aab4e7abfb3b9a55b01da"
REPO = "https://github.com/HDT-0103/SmishX-Code"
PAPER_PDF = "https://www.usenix.org/system/files/soups2025-wang.pdf"
MODELS = {
    "gemma3:12b": ("gemma3-12b", "Gemma 3 12B"),
    "qwen3-vl:8b-instruct": ("qwen3-vl-8b", "Qwen3-VL 8B Instruct"),
}

# Groups come from keyword matches on the reason the model itself gave. They describe what the
# model said, not a verified cause.
BROKEN = re.compile(
    r"404|502|broken|non-?functional|not found|non-existent|non-resolv|not resolv|resolution fail|"
    r"inaccessible|non-accessible|expired|\berror\b|DNS failure|terminated|unavailable|deleted|"
    r"blocked page|closed",
    re.I,
)
EXPLICIT = re.compile(
    r"suggestive|sexual|inappropriate|offensive|explicit|threatening|abusive|illegal", re.I
)
NO_CONTEXT = re.compile(
    r"context|nonsensical|vague|unclear|incoherent|ambiguous|cryptic|fragmented|unusual|"
    r"incomplete|grammar",
    re.I,
)
TRUSTED = re.compile(
    r"legitimate|official|valid|well-known|reputable|verified|app store|google play", re.I
)

GROUPS = {
    "fp-nourl-context": "False alarm — no URL, stated reason: missing context / unclear",
    "fp-nourl-explicit": "False alarm — no URL, stated reason: sexual, offensive or illegal",
    "fp-nourl-other": "False alarm — no URL, other reason",
    "fp-url-broken": "False alarm — has URL, stated reason: broken link / not accessible",
    "fp-url-other": "False alarm — has URL, other reason (domain, redirect, form…)",
    "fn-broken": "Missed — stated reason: broken link / not accessible",
    "fn-trusted": "Missed — stated reason: the landing page or service looks legitimate",
    "fn-other": "Missed — other reason",
}

# Hand-written descriptions of real rows (checked against their group when building).
EXAMPLES = {
    "gemma3:12b": {
        "fp-nourl-context": {364: "a short reply in a conversation", 506: "an unfinished sentence"},
        "fp-nourl-explicit": {265: "a sexual joke between acquaintances"},
        "fp-nourl-other": {474: "asking an acquaintance for an email address"},
        "fp-url-broken": {705: "order confirmation, the link returns error 502"},
        "fp-url-other": {1: "the link redirects to an Amazon sign-in page"},
        "fn-broken": {889: "survey invitation, the survey is closed"},
        "fn-trusted": {
            1015: "app promotion with a Google Play link",
            1121: "high-income job offer through a WhatsApp link",
        },
    },
    "qwen3-vl:8b-instruct": {
        "fp-nourl-context": {506: "an unfinished sentence"},
        "fp-nourl-explicit": {285: "swearing in a private conversation"},
        "fp-nourl-other": {43: "an AWS verification code"},
        "fp-url-broken": {938: "order confirmation, the link returns error 502"},
        "fp-url-other": {159: "a WhatsApp code with a verification link"},
        "fn-broken": {
            754: "parcel notice impersonating the postal service, the link returns 404",
            1116: "a message with only a shortened link that has been blocked",
        },
        "fn-trusted": {1017: "invitation to a Bitcoin group on WhatsApp"},
    },
}


def to_bool(value):
    """Same rule as experiments/evaluate.py."""
    if isinstance(value, bool):
        return value
    if isinstance(value, str) and value.strip().lower() in ("true", "false"):
        return value.strip().lower() == "true"
    return None


def load_dataset(path: Path) -> list[dict]:
    # Universal newlines on purpose: run_benchmark.py reads the CSV the same way.
    with path.open(encoding="utf-8-sig") as handle:
        return list(csv.DictReader(handle))


def load_run(path: Path, dataset: list[dict]) -> tuple[str, list[dict]]:
    """One model per file, exactly one row per dataset message. Anything else stops the run."""
    rows = [json.loads(line) for line in path.read_text(encoding="utf-8").split("\n") if line]
    models = {row["model"] for row in rows}
    if len(models) != 1:
        raise ValueError(f"{path.name}: expected one model, found {sorted(models)}")
    indexes = Counter(row["idx"] for row in rows)
    duplicates = [idx for idx, count in indexes.items() if count > 1]
    if duplicates:
        raise ValueError(f"{path.name}: duplicate idx {duplicates[:5]}")
    if set(indexes) != set(range(len(dataset))):
        raise ValueError(f"{path.name}: {len(indexes)} rows do not cover {len(dataset)} messages")
    for row in rows:
        source = dataset[row["idx"]]
        if row["label"] != source["label"] or row["SMS"] != source["SMS"]:
            raise ValueError(f"{path.name}: idx {row['idx']} differs from the dataset")
    return models.pop(), rows


def ratio(part: int, whole: int) -> float | None:
    return part / whole if whole else None


def error_group(row: dict, has_url: bool, false_positive: bool) -> str:
    reason = row.get("brief_reason") or ""
    if not false_positive:
        if BROKEN.search(reason):
            return "fn-broken"
        return "fn-trusted" if TRUSTED.search(reason) else "fn-other"
    if has_url:
        return "fp-url-broken" if BROKEN.search(reason) else "fp-url-other"
    if EXPLICIT.search(reason):
        return "fp-nourl-explicit"
    return "fp-nourl-context" if NO_CONTEXT.search(reason) else "fp-nourl-other"


def evaluate(rows: list[dict], dataset: list[dict]) -> dict:
    tp = fp = tn = fn = unparsed = 0
    total, flagged = Counter(), Counter()
    groups: dict[str, list[int]] = {key: [] for key in GROUPS}
    for row in rows:
        actual = row["label"] != "legitimate"
        predicted = to_bool(row.get("category"))
        if predicted is None:
            unparsed += 1
            continue
        total[row["label"]] += 1
        flagged[row["label"]] += predicted
        tp += actual and predicted
        fp += (not actual) and predicted
        tn += (not actual) and (not predicted)
        fn += actual and (not predicted)
        if actual != predicted:
            has_url = dataset[row["idx"]]["if_URL"].strip().startswith("1")
            groups[error_group(row, has_url, predicted)].append(row["idx"])
    scored = tp + fp + tn + fn
    precision, recall = ratio(tp, tp + fp), ratio(tp, tp + fn)
    legit_precision, legit_recall = ratio(tn, tn + fn), ratio(tn, tn + fp)

    def f1(p, r):
        return 2 * p * r / (p + r) if p and r else 0.0

    seconds = [row["seconds"] for row in rows]
    return {
        "rows": len(rows),
        "scored": scored,
        "unparsed": unparsed,
        "errors": sum(1 for row in rows if row.get("error")),
        "fallbacks": sum(1 for row in rows if row.get("detection_failed")),
        "tp": tp,
        "fp": fp,
        "tn": tn,
        "fn": fn,
        "accuracy": ratio(tp + tn, scored),
        "precision": precision,
        "recall": recall,
        "f1": f1(precision, recall),
        "legit_precision": legit_precision,
        "legit_recall": legit_recall,
        "legit_f1": f1(legit_precision, legit_recall),
        "fpr": ratio(fp, fp + tn),
        "spam_recall": ratio(flagged["spam"], total["spam"]),
        "smishing_recall": ratio(flagged["smishing"], total["smishing"]),
        "mean_seconds": sum(seconds) / len(seconds),
        "groups": groups,
    }


def metric(id_, name, definition, unit="percent", label=None):
    return {
        "id": id_,
        "name": name,
        "definition": definition,
        "unit": unit,
        "averaging": "per_class" if label else "not_applicable",
        "class_label": label,
    }


ACCURACY = metric(
    "accuracy", "Accuracy", "Share of all messages correctly classified as legitimate or malicious."
)
MAL_RECALL = metric(
    "recall-malicious",
    "Recall — malicious",
    "Share of smishing + spam messages flagged (paper: Malicious).",
    label=MALICIOUS,
)
LEGIT_RECALL = metric(
    "recall-legit",
    "Correct on legitimate messages",
    "Share of legitimate messages not flagged (legitimate-class recall).",
    label=LEGIT,
)
SMISHING_RECALL = metric(
    "recall-smishing",
    "Correct on smishing messages",
    "Share of originally smishing (paper: phishing) messages flagged as malicious.",
)
SPAM_RECALL = metric(
    "recall-spam",
    "Correct on spam messages",
    "Share of originally spam messages flagged as malicious.",
)

# (metric, key in evaluate(), scale)
GROUP_METRICS = [
    (ACCURACY, "accuracy", 100),
    (
        metric(
            "precision-malicious",
            "Precision — malicious",
            "Share of flagged messages that are really malicious.",
            label=MALICIOUS,
        ),
        "precision",
        100,
    ),
    (MAL_RECALL, "recall", 100),
    (
        metric("f1-malicious", "F1 — malicious", "Harmonic mean of P and R.", label=MALICIOUS),
        "f1",
        100,
    ),
    (
        metric(
            "precision-legit",
            "Precision — legitimate",
            "Share of passed messages that are really legitimate.",
            label=LEGIT,
        ),
        "legit_precision",
        100,
    ),
    (LEGIT_RECALL, "legit_recall", 100),
    (
        metric("f1-legit", "F1 — legitimate", "Harmonic mean of P and R.", label=LEGIT),
        "legit_f1",
        100,
    ),
    (
        metric("fpr", "False positives", "Share of legitimate messages wrongly flagged (FPR)."),
        "fpr",
        100,
    ),
    (SMISHING_RECALL, "smishing_recall", 100),
    (SPAM_RECALL, "spam_recall", 100),
    (metric("scored", "Scored samples", "category readable as True/False.", "count"), "scored", 1),
    (
        metric("unparsed", "Unreadable samples", "Not scored, counted separately.", "count"),
        "unparsed",
        1,
    ),
    (metric("errors", "Run errors", "The error field is not empty.", "count"), "errors", 1),
    (
        metric(
            "fallbacks",
            "detection_failed",
            "The pipeline returned a fallback verdict; still scored, as in evaluate.py.",
            "count",
        ),
        "fallbacks",
        1,
    ),
    (
        metric(
            "mean-time",
            "Mean time per message",
            "Measured with parallel workers; not the latency of a single request.",
            "ms",
        ),
        "mean_seconds",
        1000,
    ),
]

# Wang et al., SOUPS 2025: Table 1 (per category) and Table 2 (malicious / legitimate).
PAPER_SCORES = [
    (ACCURACY, 98.8),
    (MAL_RECALL, 99.5),
    (LEGIT_RECALL, 98.2),
    (SMISHING_RECALL, 100.0),
    (SPAM_RECALL, 99.1),
]


def error_summaries(model: str, result: dict, examples: dict) -> list[dict]:
    entries = []
    for key, title in GROUPS.items():
        indexes = result["groups"][key]
        chosen = examples.get(model, {}).get(key, {})
        if not set(chosen) <= set(indexes):
            raise ValueError(f"{model}: example idx outside group {key}")
        if not indexes:
            continue
        shown = "; ".join(f"idx {idx} ({text})" for idx, text in chosen.items())
        summary = "Grouped by keywords in the model's stated reason; the cause is not verified." + (
            f" Examples: {shown}." if shown else ""
        )
        entries.append(
            {
                "evaluation_id": "group-benchmark",
                "model_id": MODELS.get(model, (model_id(model), model))[0],
                "category": title,
                "summary": summary,
                "count": len(indexes),
                "source_ids": ["runs", "code"],
            }
        )
    return entries


def model_id(model: str) -> str:
    return re.sub(r"[^a-zA-Z0-9_.-]+", "-", model)


def build_artifact(
    runs: list[tuple[str, dict, str]],
    dataset: list[dict],
    reviewed_by: str,
    reviewed_at: str,
    examples: dict,
) -> ResearchArtifact:
    """runs: (model tag, evaluate() result, SHA-256 of the input file)."""
    if any(result["unparsed"] for _, result, _ in runs):
        raise ValueError("Unparsed rows: the matrix would silently drop samples. Resolve first.")
    size = len(dataset)
    labels = Counter(row["label"] for row in dataset)
    duplicates = size - len({row["SMS"] for row in dataset})
    with_url = sum(1 for row in dataset if row["if_URL"].strip().startswith("1"))
    models, results, errors = [], [], []
    for tag, result, _ in runs:
        identifier, name = MODELS.get(tag, (model_id(tag), tag))
        models.append(
            {
                "id": identifier,
                "name": name,
                "version": model_id(tag),
                "origin": "group",
                "description": f"Ollama tag {tag} (4-bit), replacing GPT-4o in every LLM step.",
                "labels": [LEGIT, MALICIOUS],
                "source_ids": ["code", "runs"],
            }
        )
        results.append(
            {
                "model_id": identifier,
                "scores": [
                    {"metric_id": m["id"], "value": round(result[key] * scale, 4)}
                    for m, key, scale in GROUP_METRICS
                ],
                "confusion_matrix": {
                    "orientation": "rows_actual_columns_predicted",
                    "labels": [LEGIT, MALICIOUS],
                    "counts": [[result["tn"], result["fp"]], [result["fn"], result["tp"]]],
                },
            }
        )
        errors.extend(error_summaries(tag, result, examples))
    models.append(
        {
            "id": "gpt-4o",
            "name": "GPT-4o",
            "version": "gpt-4o-2024-08-06",
            "origin": "paper",
            "description": "The model SmishX uses in the paper.",
            "labels": [LEGIT, MALICIOUS],
            "source_ids": ["paper"],
        }
    )
    hashes = [{"name": f"SHA-256 of {tag} results", "value": digest} for tag, _, digest in runs]
    fallback_note = "; ".join(
        f"{tag}: {result['fallbacks']}" for tag, result, _ in runs if result["fallbacks"]
    )
    document = {
        "schema_version": "1.0",
        "artifact_version": "lab03-benchmark-1",
        "project_id": "lab03",
        "release": {
            "permission": "public_aggregate",
            "reviewed_by": reviewed_by,
            "reviewed_at": reviewed_at,
        },
        "summary": (
            "The team ran the SmishX pipeline on the paper's 1,200 SMS with two open models and "
            "pre-collected web evidence. These are not GPT-4o results and are not directly "
            "comparable with the paper."
        ),
        "protocol": (
            "Binary legitimate / malicious (smishing + spam) classification. Paper and group "
            "results differ in model, time and evidence collection."
        ),
        "source_ids": ["paper", "code", "dataset", "runs"],
        "citations": [
            {
                "id": "paper",
                "title": "Wang et al. Can You Walk Me Through It? Explainable SMS Phishing "
                "Detection using LLM-based Agents. SOUPS 2025.",
                "url": PAPER_PDF,
                "locator": "§3, §4.1–4.2, Tables 1–2; Appendix A, Table 9; pp. 37–56",
            },
            {
                "id": "code",
                "title": "SmishX-Code, branch Tri_Test_Models",
                "url": f"{REPO}/tree/{COMMIT}",
                "locator": f"commit {COMMIT}: main.py, experiments/, kaggle/, scripts/",
            },
            {
                "id": "dataset",
                "title": "The 1,200-SMS set released with the paper",
                "url": f"{REPO}/blob/{COMMIT}/data/dataset.csv",
                "locator": "data/dataset.csv",
            },
            {
                "id": "runs",
                "title": "Per-message results of the two runs (not public: they contain SMS)",
                "url": f"{REPO}/blob/{COMMIT}/experiments/evaluate.py",
                "locator": "Scoring: experiments/evaluate.py; input files identified by SHA-256",
            },
        ],
        "sections": [
            {
                "key": "methodology",
                "origin": "paper",
                "title": "How the paper measured",
                "paragraphs": [
                    "The paper classifies in two classes: legitimate and malicious (phishing + "
                    "spam). Per-type accuracy is the share of messages of that type classified "
                    "correctly. The paper reports no precision or F1 and does not say how failed "
                    "samples were handled.",
                    "Web evidence was collected at run time, and messages with a URL were "
                    "selected while the URL was still live.",
                    "Appendix A of the paper also reports 87.4% accuracy with Qwen2.5-VL 72B and "
                    "96.2% with DeepSeek-v3; those are not the two models the team ran.",
                ],
                "source_ids": ["paper"],
            },
            {
                "key": "reproduction",
                "origin": "group",
                "title": "Configuration of the team's run",
                "paragraphs": [
                    "Web evidence (redirects, page content, WHOIS, screenshots) was collected "
                    "once on a local machine; no URL was accessed while the models ran. Prompts "
                    "are unchanged.",
                    "The configuration below is read from the code at the stated commit and has "
                    "not been checked against the run logs.",
                ],
                "configuration": [
                    {"name": "Model serving", "value": "Ollama 4-bit on Kaggle, 2 × T4"},
                    {
                        "name": "Context length",
                        "value": "8192 (kaggle/make_offline_notebook.py)",
                    },
                    {"name": "Parallelism", "value": "3 workers per GPU"},
                    {"name": "Temperature / seed", "value": "Not set by the code (Ollama default)"},
                    {
                        "name": "Retries",
                        "value": "Up to 3 times on invalid JSON; JSON mode off on the last try",
                    },
                    {
                        "name": "Screenshots",
                        "value": "Scaled to fit 2048×2048, short side at most 768",
                    },
                    {"name": "Brand search", "value": "Off"},
                    {"name": "Run date", "value": "Not provided"},
                    {"name": "Evidence collection date", "value": "Not provided (2026)"},
                    {"name": "Metrics command", "value": "backend/scripts/lab03_metrics.py"},
                    *hashes,
                ],
                "source_ids": ["code", "runs"],
            },
            {
                "key": "limitations",
                "origin": "group",
                "title": "Limits when reading the figures",
                "paragraphs": [
                    "A different model (Gemma 3 12B and Qwen3-VL 8B instead of GPT-4o), "
                    "different evidence (pre-collected in 2026, brand search off) and added "
                    "retries: not directly comparable with the paper.",
                    "Unverified hypothesis: many links in the dataset had stopped working by the "
                    "time the team collected them, which changes the evidence the model received.",
                    "The pipeline only returns True/False, so there are no three-class "
                    "(legitimate / spam / smishing) figures: not available.",
                    "Each model ran once; there are no confidence intervals."
                    + (
                        f" Fallback verdicts (detection_failed) are still scored — {fallback_note}."
                        if fallback_note
                        else ""
                    ),
                    "These figures are not from the SmishX demo on the Scanner page (the demo "
                    "uses a Gemini model on synthetic messages).",
                ],
                "source_ids": ["code", "runs"],
            },
        ],
        "datasets": [
            {
                "id": "smishx-1200",
                "name": "SmishX SMS (the paper's set)",
                "version": COMMIT[:7],
                "origin": "paper",
                "availability": "available",
                "description": "Real SMS compiled and relabelled by the paper's authors.",
                "source_ids": ["paper", "dataset"],
                "size": size,
                "annotation": "Two annotators labelled independently, then agreed (paper §4.1).",
                "quality": (
                    f"{duplicates} verbatim duplicate rows (same label), kept for scoring. The "
                    f"if_URL column marks {with_url} messages; the paper states 636."
                ),
                "duplicates": duplicates,
            }
        ],
        "models": models,
        "distributions": [
            {
                "id": "labels",
                "title": "Original label distribution",
                "kind": "class",
                "dataset_id": "smishx-1200",
                "population": "Whole set",
                "sample_size": size,
                "source_ids": ["dataset"],
                "bins": [
                    {"label": label, "count": labels[label]}
                    for label in ("legitimate", "smishing", "spam")
                    if labels[label]
                ],
            }
        ],
        "evaluations": [
            {
                "id": "paper-gpt4o",
                "title": "SmishX with GPT-4o (figures published in the paper)",
                "origin": "paper",
                "dataset_id": "smishx-1200",
                "split": "Whole set, no train/test split",
                "protocol": "Paper §4.2, Tables 1 and 2.",
                "evidence": "Live at run time; URLs still working when sampled",
                "sample_size": size,
                "source_ids": ["paper"],
                "metrics": [m for m, _ in PAPER_SCORES],
                "results": [
                    {
                        "model_id": "gpt-4o",
                        "scores": [{"metric_id": m["id"], "value": v} for m, v in PAPER_SCORES],
                    }
                ],
            },
            {
                "id": "group-benchmark",
                "title": "Team reproduction with open models",
                "origin": "group",
                "dataset_id": "smishx-1200",
                "split": "Whole set, no train/test split",
                "protocol": (
                    "Scored as in experiments/evaluate.py: the positive class is smishing + "
                    "spam; category is normalised from bool or string; unreadable samples are "
                    "not scored and are counted separately."
                ),
                "evidence": "Pre-collected (cached) in 2026; brand search off",
                "sample_size": size,
                "source_ids": ["code", "runs", "dataset"],
                "metrics": [m for m, _, _ in GROUP_METRICS],
                "results": results,
            },
        ],
        "error_analysis": errors,
    }
    return ResearchArtifact.model_validate(document)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("runs", nargs="+", type=Path, help="One JSONL file per model")
    parser.add_argument("--dataset", required=True, type=Path, help="SmishX data/dataset.csv")
    parser.add_argument("--out", type=Path, help="Write research.json here")
    parser.add_argument("--reviewed-by", help="Required with --out")
    parser.add_argument("--reviewed-at", help="YYYY-MM-DD, required with --out")
    args = parser.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")

    dataset = load_dataset(args.dataset)
    runs = []
    for path in args.runs:
        tag, rows = load_run(path, dataset)
        result = evaluate(rows, dataset)
        runs.append((tag, result, hashlib.sha256(path.read_bytes()).hexdigest()))
        print(f"\n== {tag}")
        print(
            "rows {rows}  scored {scored}  unparsed {unparsed}  errors {errors}  "
            "detection fallbacks {fallbacks}".format(**result)
        )
        print(
            "accuracy {accuracy:.4f}  precision {precision:.4f}  recall {recall:.4f}  "
            "f1 {f1:.4f}".format(**result)
        )
        print("TP {tp}  FP {fp}  TN {tn}  FN {fn}  FPR {fpr:.4f}".format(**result))
        print(
            "legitimate P {legit_precision:.4f} R {legit_recall:.4f} F1 {legit_f1:.4f}  "
            "smishing recall {smishing_recall:.4f}  spam recall {spam_recall:.4f}  "
            "mean {mean_seconds:.1f}s".format(**result)
        )
        for key, indexes in result["groups"].items():
            print(f"  {key:18s} {len(indexes)}")

    if args.out:
        if not (args.reviewed_by and args.reviewed_at):
            parser.error("--out requires --reviewed-by and --reviewed-at")
        artifact = build_artifact(runs, dataset, args.reviewed_by, args.reviewed_at, EXAMPLES)
        args.out.parent.mkdir(parents=True, exist_ok=True)
        text = json.dumps(artifact.model_dump(mode="json"), ensure_ascii=False, indent=2)
        args.out.write_text(text + "\n", encoding="utf-8", newline="\n")
        print(f"\nwrote {args.out}")


if __name__ == "__main__":
    main()
