import json
import sys
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND / "scripts"))

import lab03_metrics as metrics  # noqa: E402

from app.research import load_report  # noqa: E402

ROWS = json.loads((BACKEND / "tests/fixtures/lab03-run-TEST-ONLY.json").read_text("utf-8"))["rows"]


def fixture():
    dataset = [{key: row[key] for key in ("SMS", "label", "if_URL")} for row in ROWS]
    run = [
        {
            "idx": index,
            "label": row["label"],
            "model": "test-only:model",
            "SMS": row["SMS"],
            "category": row["category"],
            "brief_reason": row["brief_reason"],
            "detection_failed": False,
            "error": None,
            "seconds": row["seconds"],
        }
        for index, row in enumerate(ROWS)
    ]
    return dataset, run


def write(tmp_path, run):
    path = tmp_path / "run.jsonl"
    path.write_text("".join(json.dumps(row) + "\n" for row in run), encoding="utf-8")
    return path


def test_binary_metrics_normalise_bool_and_string_categories():
    dataset, run = fixture()
    result = metrics.evaluate(run, dataset)
    assert (result["tp"], result["fp"], result["tn"], result["fn"]) == (3, 2, 2, 1)
    assert result["accuracy"] == 5 / 8
    assert result["precision"] == 3 / 5
    assert result["recall"] == 3 / 4
    assert result["f1"] == pytest.approx(2 / 3)
    assert result["fpr"] == 0.5
    assert (result["smishing_recall"], result["spam_recall"]) == (0.5, 1.0)
    assert result["mean_seconds"] == 4.5
    assert result["groups"]["fp-url-broken"] == [2]
    assert result["groups"]["fp-nourl-context"] == [3]
    assert result["groups"]["fn-trusted"] == [5]


def test_unreadable_verdicts_are_counted_and_block_the_export():
    dataset, run = fixture()
    run[0]["category"] = None
    result = metrics.evaluate(run, dataset)
    assert (result["scored"], result["unparsed"]) == (7, 1)
    with pytest.raises(ValueError, match="Unparsed"):
        metrics.build_artifact(
            [("test-only:model", result, "0" * 64)], dataset, "TEST ONLY", "2026-01-01", {}
        )


@pytest.mark.parametrize(
    ("change", "message"),
    [
        (lambda run: run.append(dict(run[0])), "duplicate idx"),
        (lambda run: run.pop(), "do not cover"),
        (lambda run: run[0].update(label="spam"), "differs from the dataset"),
        (lambda run: run[0].update(model="other"), "expected one model"),
    ],
)
def test_anomalous_input_stops_the_run(tmp_path, change, message):
    dataset, run = fixture()
    change(run)
    with pytest.raises(ValueError, match=message):
        metrics.load_run(write(tmp_path, run), dataset)


def test_export_is_aggregate_only(tmp_path):
    dataset, run = fixture()
    tag, rows = metrics.load_run(write(tmp_path, run), dataset)
    artifact = metrics.build_artifact(
        [(tag, metrics.evaluate(rows, dataset), "0" * 64)],
        dataset,
        "TEST ONLY",
        "2026-01-01",
        {tag: {"fp-url-broken": {2: "TEST ONLY description"}}},
    )
    group = next(item for item in artifact.evaluations if item.origin == "group")
    assert group.results[0].confusion_matrix.counts == [[2, 2], [1, 3]]
    text = artifact.model_dump_json()
    assert "TEST ONLY message" not in text
    assert "idx 2 (TEST ONLY description)" in text


def test_example_must_belong_to_its_group():
    dataset, run = fixture()
    with pytest.raises(ValueError, match="outside group"):
        metrics.error_summaries(
            "test-only:model",
            metrics.evaluate(run, dataset),
            {"test-only:model": {"fn-broken": {0: "TEST ONLY"}}},
        )


def test_committed_release_is_valid_and_internally_consistent():
    report = load_report(BACKEND / "research_release", "lab03")
    assert report.status == "available"
    artifact = report.artifact
    group = next(item for item in artifact.evaluations if item.origin == "group")
    for row in group.results:
        (tn, fp), (fn, tp) = row.confusion_matrix.counts
        scores = {score.metric_id: score.value for score in row.scores}
        assert tn + fp + fn + tp == 1200
        assert scores["accuracy"] == pytest.approx(100 * (tp + tn) / 1200, abs=1e-4)
        errors = [e for e in artifact.error_analysis if e.model_id == row.model_id]
        assert sum(e.count for e in errors) == fp + fn
