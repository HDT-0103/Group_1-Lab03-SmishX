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

LEGIT, MALICIOUS = "Hợp lệ", "Độc hại"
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
    "fp-nourl-context": "Báo nhầm — tin không có URL, lý do nêu: thiếu ngữ cảnh / khó hiểu",
    "fp-nourl-explicit": "Báo nhầm — tin không có URL, lý do nêu: gợi dục, xúc phạm, phi pháp",
    "fp-nourl-other": "Báo nhầm — tin không có URL, lý do khác",
    "fp-url-broken": "Báo nhầm — tin có URL, lý do nêu: liên kết lỗi / không truy cập được",
    "fp-url-other": "Báo nhầm — tin có URL, lý do khác (tên miền, chuyển hướng, biểu mẫu…)",
    "fn-broken": "Bỏ sót — lý do nêu: liên kết lỗi / không truy cập được",
    "fn-trusted": "Bỏ sót — lý do nêu: trang đích hoặc dịch vụ trông hợp lệ",
    "fn-other": "Bỏ sót — lý do khác",
}

# Hand-written descriptions of real rows (checked against their group when building).
EXAMPLES = {
    "gemma3:12b": {
        "fp-nourl-context": {364: "câu trả lời ngắn trong hội thoại", 506: "một câu bỏ lửng"},
        "fp-nourl-explicit": {265: "chuyện đùa gợi dục giữa người quen"},
        "fp-nourl-other": {474: "xin địa chỉ email giữa người quen"},
        "fp-url-broken": {705: "xác nhận đơn hàng, liên kết trả lỗi 502"},
        "fp-url-other": {1: "liên kết chuyển tới trang đăng nhập Amazon"},
        "fn-broken": {889: "mời làm khảo sát, khảo sát đã đóng"},
        "fn-trusted": {
            1015: "quảng bá ứng dụng bằng liên kết Google Play",
            1121: "mời việc làm thu nhập cao qua liên kết WhatsApp",
        },
    },
    "qwen3-vl:8b-instruct": {
        "fp-nourl-context": {506: "một câu bỏ lửng"},
        "fp-nourl-explicit": {285: "câu chửi trong hội thoại cá nhân"},
        "fp-nourl-other": {43: "mã xác thực AWS"},
        "fp-url-broken": {938: "xác nhận đơn hàng, liên kết trả lỗi 502"},
        "fp-url-other": {159: "mã WhatsApp kèm liên kết xác thực"},
        "fn-broken": {
            754: "báo bưu kiện mạo danh bưu chính, liên kết trả 404",
            1116: "tin chỉ có một liên kết rút gọn đã bị chặn",
        },
        "fn-trusted": {1017: "mời vào nhóm Bitcoin qua WhatsApp"},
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


ACCURACY = metric("accuracy", "Accuracy", "Tỉ lệ phân loại đúng hợp lệ / độc hại trên mọi tin.")
MAL_RECALL = metric(
    "recall-malicious",
    "Recall — độc hại",
    "Tỉ lệ tin smishing + spam được gắn cờ (paper: Malicious).",
    label=MALICIOUS,
)
LEGIT_RECALL = metric(
    "recall-legit",
    "Đúng trên tin legitimate",
    "Tỉ lệ tin legitimate không bị gắn cờ (recall lớp hợp lệ).",
    label=LEGIT,
)
SMISHING_RECALL = metric(
    "recall-smishing",
    "Đúng trên tin smishing",
    "Tỉ lệ tin có nhãn gốc smishing (paper: phishing) được gắn cờ độc hại.",
)
SPAM_RECALL = metric(
    "recall-spam", "Đúng trên tin spam", "Tỉ lệ tin có nhãn gốc spam được gắn cờ độc hại."
)

# (metric, key in evaluate(), scale)
GROUP_METRICS = [
    (ACCURACY, "accuracy", 100),
    (
        metric(
            "precision-malicious",
            "Precision — độc hại",
            "Trong các tin bị gắn cờ, tỉ lệ thật sự độc hại.",
            label=MALICIOUS,
        ),
        "precision",
        100,
    ),
    (MAL_RECALL, "recall", 100),
    (
        metric("f1-malicious", "F1 — độc hại", "Trung bình điều hòa P và R.", label=MALICIOUS),
        "f1",
        100,
    ),
    (
        metric(
            "precision-legit",
            "Precision — hợp lệ",
            "Trong các tin được cho qua, tỉ lệ thật sự hợp lệ.",
            label=LEGIT,
        ),
        "legit_precision",
        100,
    ),
    (LEGIT_RECALL, "legit_recall", 100),
    (
        metric("f1-legit", "F1 — hợp lệ", "Trung bình điều hòa P và R.", label=LEGIT),
        "legit_f1",
        100,
    ),
    (
        metric("fpr", "Dương tính giả", "Tỉ lệ tin legitimate bị gắn cờ nhầm (FPR)."),
        "fpr",
        100,
    ),
    (SMISHING_RECALL, "smishing_recall", 100),
    (SPAM_RECALL, "spam_recall", 100),
    (metric("scored", "Mẫu được chấm", "category đọc được True/False.", "count"), "scored", 1),
    (
        metric("unparsed", "Mẫu không đọc được", "Không chấm, được đếm riêng.", "count"),
        "unparsed",
        1,
    ),
    (metric("errors", "Mẫu lỗi chạy", "Trường error khác rỗng.", "count"), "errors", 1),
    (
        metric(
            "fallbacks",
            "detection_failed",
            "Pipeline trả phán quyết dự phòng; vẫn được chấm như evaluate.py.",
            "count",
        ),
        "fallbacks",
        1,
    ),
    (
        metric(
            "mean-time",
            "Thời gian trung bình mỗi tin",
            "Đo khi nhiều worker chạy song song; không phải độ trễ của một yêu cầu đơn lẻ.",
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
        summary = "Theo từ khóa trong lý do mô hình nêu; chưa kiểm chứng nguyên nhân." + (
            f" Ví dụ: {shown}." if shown else ""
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
                "description": f"Ollama tag {tag} (bản 4-bit), thay GPT-4o ở mọi bước LLM.",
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
            "description": "Mô hình của SmishX trong paper.",
            "labels": [LEGIT, MALICIOUS],
            "source_ids": ["paper"],
        }
    )
    hashes = [{"name": f"SHA-256 kết quả {tag}", "value": digest} for tag, _, digest in runs]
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
            "Nhóm chạy pipeline SmishX trên 1.200 SMS của paper bằng hai mô hình mở với "
            "bằng chứng web thu thập sẵn. Đây không phải kết quả GPT-4o và không so sánh trực "
            "tiếp được với paper."
        ),
        "protocol": (
            "Phân loại nhị phân hợp lệ / độc hại (smishing + spam). Kết quả paper và kết quả "
            "nhóm khác mô hình, thời điểm và cách thu thập bằng chứng."
        ),
        "source_ids": ["paper", "code", "dataset", "runs"],
        "citations": [
            {
                "id": "paper",
                "title": "Wang et al. Can You Walk Me Through It? Explainable SMS Phishing "
                "Detection using LLM-based Agents. SOUPS 2025.",
                "url": PAPER_PDF,
                "locator": "§3, §4.1–4.2, Bảng 1–2; Phụ lục A, Bảng 9; tr. 37–56",
            },
            {
                "id": "code",
                "title": "SmishX-Code, nhánh Tri_Test_Models",
                "url": f"{REPO}/tree/{COMMIT}",
                "locator": f"commit {COMMIT}: main.py, experiments/, kaggle/, scripts/",
            },
            {
                "id": "dataset",
                "title": "Tập 1.200 SMS đi kèm paper",
                "url": f"{REPO}/blob/{COMMIT}/data/dataset.csv",
                "locator": "data/dataset.csv",
            },
            {
                "id": "runs",
                "title": "Kết quả từng tin của hai lần chạy (không công khai: chứa SMS)",
                "url": f"{REPO}/blob/{COMMIT}/experiments/evaluate.py",
                "locator": "Cách chấm: experiments/evaluate.py; tệp đầu vào xác định bằng SHA-256",
            },
        ],
        "sections": [
            {
                "key": "methodology",
                "origin": "paper",
                "title": "Cách paper đo",
                "paragraphs": [
                    "Paper phân loại nhị phân: hợp lệ và độc hại (phishing + spam). Accuracy "
                    "theo từng loại là tỉ lệ tin loại đó được phân loại đúng. Paper không báo "
                    "precision, F1 và không nêu cách xử lý mẫu lỗi.",
                    "Bằng chứng web được thu thập khi chạy, và tin có URL được chọn khi URL còn "
                    "hoạt động.",
                    "Phụ lục A của paper còn báo accuracy 87,4% với Qwen2.5-VL 72B và 96,2% với "
                    "DeepSeek-v3; đó không phải hai mô hình nhóm đã chạy.",
                ],
                "source_ids": ["paper"],
            },
            {
                "key": "reproduction",
                "origin": "group",
                "title": "Cấu hình lần chạy của nhóm",
                "paragraphs": [
                    "Bằng chứng web (chuyển hướng, nội dung trang, WHOIS, ảnh chụp) được thu "
                    "thập một lần trên máy cục bộ; khi chạy mô hình không URL nào được truy "
                    "cập. Prompt giữ nguyên.",
                    "Cấu hình dưới đây đọc từ mã ở commit đã nêu, chưa đối chiếu với log của "
                    "lần chạy.",
                ],
                "configuration": [
                    {"name": "Phục vụ mô hình", "value": "Ollama 4-bit trên Kaggle, 2 × T4"},
                    {
                        "name": "Context length",
                        "value": "8192 (kaggle/make_offline_notebook.py)",
                    },
                    {"name": "Song song", "value": "3 worker mỗi GPU"},
                    {"name": "Nhiệt độ / seed", "value": "Mã không đặt (mặc định của Ollama)"},
                    {
                        "name": "Thử lại",
                        "value": "Tối đa 3 lần khi JSON sai; lần cuối tắt JSON mode",
                    },
                    {
                        "name": "Ảnh chụp",
                        "value": "Thu nhỏ vừa 2048×2048, cạnh ngắn tối đa 768",
                    },
                    {"name": "Brand search", "value": "Tắt"},
                    {"name": "Ngày chạy", "value": "Chưa cung cấp"},
                    {"name": "Ngày thu thập bằng chứng", "value": "Chưa cung cấp (năm 2026)"},
                    {"name": "Lệnh tính số", "value": "backend/scripts/lab03_metrics.py"},
                    *hashes,
                ],
                "source_ids": ["code", "runs"],
            },
            {
                "key": "limitations",
                "origin": "group",
                "title": "Giới hạn khi đọc số",
                "paragraphs": [
                    "Khác mô hình (Gemma 3 12B, Qwen3-VL 8B thay GPT-4o), khác bằng chứng (thu "
                    "thập sẵn năm 2026, tắt brand search) và có thêm thử lại: không so sánh "
                    "trực tiếp với paper.",
                    "Giả thuyết, chưa kiểm chứng: nhiều liên kết của tập dữ liệu đã ngừng hoạt "
                    "động khi nhóm thu thập, làm thay đổi bằng chứng mà mô hình nhận được.",
                    "Pipeline chỉ trả True/False nên không có số liệu ba lớp (legitimate / spam "
                    "/ smishing): không khả dụng.",
                    "Mỗi mô hình chạy một lần; không có khoảng tin cậy."
                    + (
                        f" Phán quyết dự phòng (detection_failed) vẫn được chấm — {fallback_note}."
                        if fallback_note
                        else ""
                    ),
                    "Các số này không phải của bản demo SmishX trên trang Scanner (demo dùng "
                    "mô hình Gemini trên tin tổng hợp).",
                ],
                "source_ids": ["code", "runs"],
            },
        ],
        "datasets": [
            {
                "id": "smishx-1200",
                "name": "SmishX SMS (tập của paper)",
                "version": COMMIT[:7],
                "origin": "paper",
                "availability": "available",
                "description": "SMS thực tế do tác giả paper tổng hợp và gán nhãn lại.",
                "source_ids": ["paper", "dataset"],
                "size": size,
                "annotation": "Hai người gán nhãn độc lập rồi thống nhất (paper §4.1).",
                "quality": (
                    f"{duplicates} dòng lặp nguyên văn (cùng nhãn), giữ nguyên khi chấm. Cột "
                    f"if_URL đánh dấu {with_url} tin; paper ghi 636."
                ),
                "duplicates": duplicates,
            }
        ],
        "models": models,
        "distributions": [
            {
                "id": "labels",
                "title": "Phân bố nhãn gốc",
                "kind": "class",
                "dataset_id": "smishx-1200",
                "population": "Toàn bộ tập",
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
                "title": "SmishX với GPT-4o (số công bố trong paper)",
                "origin": "paper",
                "dataset_id": "smishx-1200",
                "split": "Toàn bộ tập, không chia train/test",
                "protocol": "Paper §4.2, Bảng 1 và Bảng 2.",
                "evidence": "Trực tiếp khi chạy; URL còn hoạt động lúc chọn mẫu",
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
                "title": "Nhóm tái tạo với mô hình mở",
                "origin": "group",
                "dataset_id": "smishx-1200",
                "split": "Toàn bộ tập, không chia train/test",
                "protocol": (
                    "Chấm như experiments/evaluate.py: lớp dương là smishing + spam; category "
                    "dạng bool hoặc chuỗi được chuẩn hóa; mẫu không đọc được không chấm và "
                    "được đếm riêng."
                ),
                "evidence": "Thu thập sẵn (cache) năm 2026; brand search tắt",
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
