"""
Run the SmishX pipeline over data/dataset.csv with a chosen LLM and save one
JSON line per message. Safe to stop and re-run: messages already in the output
file are skipped.

Example (local Ollama):
    LLM_BASE_URL=http://localhost:11434/v1 LLM_API_KEY=ollama \
    python experiments/run_benchmark.py --model gemma3:4b --limit 5
"""

import argparse
import csv
import json
import os
import re
import sys
import time
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO_ROOT))

import config  # noqa: E402
from main import SMSPhishingDetector  # noqa: E402


def is_set(value):
    return bool(value) and not str(value).startswith("your_")


def load_done(path):
    done = set()
    if path.exists():
        with open(path, encoding="utf-8") as f:
            for line in f:
                try:
                    done.add(json.loads(line)["idx"])
                except (ValueError, KeyError):
                    pass
    return done


def block_external_network():
    """Hard guarantee for offline runs: only localhost (the LLM server) may be contacted,
    and the screenshot crawler cannot be started. Any other attempt raises an error."""
    import socket
    import subprocess

    allowed = ("localhost", "127.0.0.1", "::1")
    real_connect = socket.socket.connect

    def connect(sock, address):
        host = address[0] if isinstance(address, tuple) else address
        if host not in allowed:
            raise OSError(f"offline mode: blocked connection to {host}")
        return real_connect(sock, address)

    socket.socket.connect = connect
    real_getaddrinfo = socket.getaddrinfo

    def getaddrinfo(host, *a, **k):
        if host not in allowed:
            raise OSError(f"offline mode: blocked DNS lookup of {host}")
        return real_getaddrinfo(host, *a, **k)

    socket.getaddrinfo = getaddrinfo
    real_run = subprocess.run

    def run(cmd, *a, **k):
        if cmd and str(cmd[0]).endswith("node"):
            raise OSError("offline mode: crawler blocked")
        return real_run(cmd, *a, **k)

    subprocess.run = run


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", default=config.llm_model)
    ap.add_argument("--base-url", default=config.llm_base_url)
    ap.add_argument("--dataset", default=str(REPO_ROOT / "data" / "dataset.csv"))
    ap.add_argument("--out", default=None, help="JSONL output (default experiments/results/<model>.jsonl)")
    ap.add_argument("--workdir", default=None, help="Per-message analysis folders")
    ap.add_argument("--start", type=int, default=0)
    ap.add_argument("--limit", type=int, default=None)
    ap.add_argument("--time-budget-hours", type=float, default=None,
                    help="Stop cleanly after this many hours (e.g. 11 on Kaggle)")
    ap.add_argument("--shard", type=int, default=0, help="This worker's shard index")
    ap.add_argument("--num-shards", type=int, default=1, help="Split messages across N workers")
    ap.add_argument("--evidence-dir", default=None,
                    help="Use web evidence from scripts/collect_evidence.py; no URL is contacted")
    ap.add_argument("--no-screenshot", action="store_true")
    ap.add_argument("--no-brand-search", action="store_true")
    args = ap.parse_args()

    safe = re.sub(r"[^A-Za-z0-9._-]+", "_", args.model)
    out = Path(args.out or REPO_ROOT / "experiments" / "results" / f"{safe}.jsonl")
    workdir = Path(args.workdir or REPO_ROOT / "experiments" / "results" / f"{safe}_analysis")
    out.parent.mkdir(parents=True, exist_ok=True)

    brand_search = not args.no_brand_search
    if brand_search and not (is_set(config.google_cloud_API_key) and is_set(config.search_engine_ID)):
        print("[warn] Google Custom Search keys not set -> brand search disabled")
        brand_search = False
    if args.evidence_dir:
        block_external_network()
        print(f"[info] Offline evidence mode: {args.evidence_dir} (external network blocked)")
    elif not is_set(config.jina_api_key):
        print("[info] No Jina key -> using keyless r.jina.ai (rate-limited)")

    detector = SMSPhishingDetector(
        openai_api_key=config.llm_api_key,
        jina_api_key=config.jina_api_key,
        google_cloud_API_key=config.google_cloud_API_key,
        search_engine_id=config.search_engine_ID,
        model=args.model,
        base_url=args.base_url,
        evidence_dir=args.evidence_dir,
    )

    with open(args.dataset, encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    end = len(rows) if args.limit is None else min(len(rows), args.start + args.limit)
    # Skip messages finished in any result file of this model (e.g. other shards or an
    # earlier run with a different number of workers)
    done = set()
    for f in out.parent.glob(f"{safe}*.jsonl"):
        done |= load_done(f)
    todo = [i for i in range(args.start, end) if i not in done and i % args.num_shards == args.shard]
    print(f"shard={args.shard}/{args.num_shards} model={args.model} base_url={args.base_url} todo={len(todo)} already_done={len(done)} "
          f"screenshot={not args.no_screenshot} brand_search={brand_search}", flush=True)

    t_start = time.time()
    for n, i in enumerate(todo, 1):
        if args.time_budget_hours and time.time() - t_start > args.time_budget_hours * 3600:
            print("[stop] time budget reached; re-run to resume", flush=True)
            break
        row = rows[i]
        print(f"start idx={i}", flush=True)
        msg_dir = workdir / str(i)
        rec = {"idx": i, "label": row["label"], "model": args.model, "SMS": row["SMS"]}
        t0 = time.time()
        try:
            detector.detect_sms_phishing(
                row["SMS"], output_dir=str(msg_dir),
                enable_screenshot=not args.no_screenshot,
                enable_brand_search=brand_search,
            )
            with open(msg_dir / "analysis_output.json", encoding="utf-8") as af:
                analysis = json.load(af)
            det = analysis.get("detect_result", {})
            rec.update({
                "category": det.get("category"),
                "brief_reason": det.get("brief_reason"),
                "detection_failed": det.get("brief_reason") == "Analysis failed",
                "user_friendly_output": analysis.get("user_friendly_output"),
                "error": None,
            })
        except Exception as e:  # keep going; record the failure
            rec.update({"category": None, "error": f"{type(e).__name__}: {e}"[:500]})
        rec["seconds"] = round(time.time() - t0, 1)
        with open(out, "a", encoding="utf-8") as of:
            of.write(json.dumps(rec, ensure_ascii=False) + "\n")
        print(f"[{n}/{len(todo)}] idx={i} label={row['label']} category={rec['category']} "
              f"{rec['seconds']}s{' ERROR ' + rec['error'] if rec['error'] else ''}", flush=True)


if __name__ == "__main__":
    main()
