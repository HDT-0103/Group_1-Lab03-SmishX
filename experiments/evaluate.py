"""
Compute Accuracy / Precision / Recall / F1 from run_benchmark.py output.
Positive class = phishing or spam (smishing + spam labels), as in the paper.

    python experiments/evaluate.py experiments/results/*.jsonl
"""

import json
import sys
from collections import Counter


def to_bool(v):
    if isinstance(v, bool):
        return v
    if isinstance(v, str) and v.strip().lower() in ("true", "false"):
        return v.strip().lower() == "true"
    return None


def load(paths):
    """Group records by model across files (shard files of one model are merged)."""
    by_model = {}
    for path in paths:
        with open(path, encoding="utf-8") as f:
            for line in f:
                r = json.loads(line)
                by_model.setdefault(r["model"], {})[r["idx"]] = r
    return by_model


def evaluate(model, recs):
    tp = fp = tn = fn = 0
    unparsed = 0
    per_label = Counter()
    per_label_flagged = Counter()
    for r in recs.values():
        y = r["label"] != "legitimate"
        p = to_bool(r.get("category"))
        if p is None:
            unparsed += 1
            continue
        per_label[r["label"]] += 1
        per_label_flagged[r["label"]] += p
        tp += y and p
        fp += (not y) and p
        tn += (not y) and (not p)
        fn += y and (not p)
    n = tp + fp + tn + fn
    prec = tp / (tp + fp) if tp + fp else 0.0
    rec = tp / (tp + fn) if tp + fn else 0.0
    f1 = 2 * prec * rec / (prec + rec) if prec + rec else 0.0
    print(f"\n== {model}")
    print(f"messages run: {len(recs)}  scored: {n}  errors/unparsed: {unparsed}  "
          f"detection fallbacks: {sum(1 for r in recs.values() if r.get('detection_failed'))}")
    if n:
        print(f"accuracy {(tp + tn) / n:.4f}  precision {prec:.4f}  recall {rec:.4f}  f1 {f1:.4f}")
        print(f"TP {tp}  FP {fp}  TN {tn}  FN {fn}")
        for lab in ("legitimate", "spam", "smishing"):
            if per_label[lab]:
                print(f"  flagged as phishing/spam | {lab:10s}: {per_label_flagged[lab]}/{per_label[lab]}")


if __name__ == "__main__":
    for model, recs in load(sys.argv[1:]).items():
        evaluate(model, recs)
