"""Record the synthetic demo cases through a running worker, then review and approve them.

  python worker/record_cases.py run      # throttled, resumable; stages raw results
  python worker/record_cases.py report   # table: expected vs predicted, failed steps, latency
  python worker/record_cases.py approve --all [--exclude id,id]   # write reviewed runs + manifest

Nothing is edited or filtered: a wrong verdict or a failed tool step is recorded as it came.
The only thing that is retried is an LLM *quota* error (HTTP 429 from the provider, reported by
the worker as a failed LLM step "RateLimitError"), because that is infrastructure noise, not the
behaviour of the case. Cases already approved (same exact SMS text) are never re-run.
Screenshots are not saved (the web app does not use them).
"""
import argparse
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CASES = ROOT / "worker" / "demo_cases.json"
# RECORD_OUT / RECORD_STAGING let a different model be recorded without touching earlier runs
OUT = Path(os.getenv("RECORD_OUT") or ROOT / "recorded_runs")
STAGING = Path(os.getenv("RECORD_STAGING") or OUT / "staging")
QUOTA_REASON = "RateLimitError"
SENSITIVE = [
    (re.compile(r"[\w.+-]+@[\w-]+\.[\w.]+"), "e-mail address"),
    (re.compile(r"(?<![\d-])\+?\d(?:[\s().-]?\d){8,}(?![\d-])"), "phone-number-like digits (9+)"),
    (re.compile(r"AIza[0-9A-Za-z_-]{20,}|AQ\.[0-9A-Za-z_-]{20,}|sk-[0-9A-Za-z]{16,}|Bearer\s+\S{12,}"), "key/token"),
]


def token() -> str:
    if os.getenv("WORKER_TOKEN"):
        return os.environ["WORKER_TOKEN"]
    env = ROOT / "worker" / ".env"
    for line in env.read_text(encoding="utf-8").splitlines() if env.exists() else []:
        if line.startswith("WORKER_TOKEN="):
            return line.split("=", 1)[1].strip()
    sys.exit("WORKER_TOKEN is not set (env or worker/.env)")


def load_cases() -> list:
    return json.loads(CASES.read_text(encoding="utf-8"))["cases"]


def approved_runs() -> dict:
    """sms text -> (file name, doc) for runs already reviewed and saved."""
    runs = {}
    for path in OUT.glob("*.json"):
        if path.name == "manifest.json":
            continue
        try:
            doc = json.loads(path.read_text(encoding="utf-8"))
            if doc.get("approved_by_user") is True:
                runs[doc["sms"]] = (path.name, doc)
        except (OSError, ValueError, KeyError):
            continue
    return runs


def staged(case_id: str):
    path = STAGING / f"{case_id}.json"
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else None


def call(url: str, sms: str):
    request = urllib.request.Request(
        f"{url}/analyze", data=json.dumps({"text": sms}).encode(), method="POST",
        headers={"Authorization": f"Bearer {token()}", "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(request, timeout=420) as response:
            return response.status, json.loads(response.read())
    except urllib.error.HTTPError as error:
        try:
            return error.code, json.loads(error.read())
        except ValueError:
            return error.code, None


def quota_hit(body) -> bool:
    """A step failed because the LLM provider answered with a rate-limit error."""
    return bool(body) and any(
        s.get("status") == "failed" and QUOTA_REASON in s.get("summary", "") for s in body.get("steps", []))


def cmd_run(args):
    cases = load_cases()
    if args.only:
        cases = [c for c in cases if c["id"] in args.only.split(",")]
    done = approved_runs()
    todo = [c for c in cases if c["sms"] not in done and not (staged(c["id"]) or {}).get("result")]
    print(f"{len(cases)} selected, {len(cases) - len(todo)} already recorded/staged, {len(todo)} to run", flush=True)
    STAGING.mkdir(parents=True, exist_ok=True)
    for index, case in enumerate(todo):
        for attempt in range(args.max_retries + 1):
            try:
                status, body = call(args.url, case["sms"])
            except (urllib.error.URLError, OSError) as error:
                print(f"STOP: worker unreachable ({type(error).__name__}). Remaining: "
                      f"{[c['id'] for c in todo[index:]]}")
                return 2
            wait = None
            if status == 429:
                wait = 30 * 2 ** attempt  # worker busy or rate limited
            elif quota_hit(body):
                wait = 60 * 2 ** attempt  # provider quota: not the case's behaviour, retry later
            if wait is None:
                break
            if attempt == args.max_retries:
                print(f"STOP: quota/busy persisted for '{case['id']}' after {attempt + 1} tries. "
                      f"Not recorded: {[c['id'] for c in todo[index:]]}")
                return 3
            print(f"  {case['id']}: quota/busy (HTTP {status}); waiting {wait}s (try {attempt + 1}/{args.max_retries})", flush=True)
            time.sleep(wait)
        (STAGING / f"{case['id']}.json").write_text(json.dumps({
            "case_id": case["id"], "sms": case["sms"], "http_status": status, "result": body,
            "staged_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "attempts": attempt + 1}, ensure_ascii=False, indent=2), encoding="utf-8")
        verdict = (body or {}).get("verdict", {}).get("label")
        print(f"[{index + 1}/{len(todo)}] {case['id']}: HTTP {status}, predicted={verdict}, attempts={attempt + 1}", flush=True)
        if index < len(todo) - 1:
            time.sleep(args.sleep)
    print("done")
    return 0


def row(case: dict, doc):
    result = (doc or {}).get("result") or {}
    label = (result.get("verdict") or {}).get("label")
    steps = result.get("steps", [])
    failed = [f"{s['name']}({s['summary'][:28]})" for s in steps if s["status"] == "failed"]
    skipped = [s["name"] for s in steps if s["status"] == "skipped"]
    meta = result.get("metadata", {})
    return label, failed, skipped, meta.get("total_latency_ms"), meta.get("llm_calls", sum(1 for s in steps if str(s["source"]).startswith("llm")))


def cmd_report(_args):
    done = approved_runs()
    print(f"{'case':24} {'src':8} {'expected':17} {'predicted':17} {'match':6} {'llm':3} {'ms':>6}  failed / skipped steps")
    for case in load_cases():
        if case["sms"] in done:
            doc, source = done[case["sms"]][1], "approved"
        elif staged(case["id"]):
            doc, source = staged(case["id"]), "staged"
        else:
            print(f"{case['id']:24} {'-':8} {case['expected_label']:17} (not recorded)")
            continue
        label, failed, skipped, ms, llm = row(case, doc)
        match = "-" if label is None else "yes" if label == case["expected_label"] else "NO"
        print(f"{case['id']:24} {source:8} {case['expected_label']:17} {str(label):17} {match:6} {llm:<3} {ms or 0:>6}  "
              f"{'; '.join(failed) or '-'} / {', '.join(skipped) or '-'}")


def cmd_approve(args):
    cases = {c["id"]: c for c in load_cases()}
    ids = list(cases) if args.all else args.ids.split(",")
    exclude = set((args.exclude or "").split(","))
    OUT.mkdir(exist_ok=True)
    done = approved_runs()
    for case_id in ids:
        case = cases[case_id]
        if case_id in exclude or case["sms"] in done:
            continue
        doc = staged(case_id)
        result = (doc or {}).get("result")
        label = ((result or {}).get("verdict") or {}).get("label")
        if label is None:
            print(f"skip {case_id}: no verdict to replay"); continue
        text = json.dumps(result, ensure_ascii=False)
        hits = [name for pattern, name in SENSITIVE if pattern.search(text)]
        if hits and not args.force:
            print(f"REFUSED {case_id}: possible {', '.join(hits)} in output; inspect, then --force or --exclude"); continue
        run_id = result["metadata"]["run_id"]
        (OUT / f"{run_id}.json").write_text(json.dumps(
            {"sms": case["sms"], "approved_by_user": True, "screenshots": [], "result": result},
            ensure_ascii=False, indent=2), encoding="utf-8")
        print(f"approved {case_id} -> {run_id}.json")
    done = approved_runs()
    manifest = {"note": "expected_label is the team's own judgement for illustration; it is not ground truth.",
                "cases": [{"id": c["id"], "name": c["name"], "language": c["lang"], "outside_paper": c["outside_paper"],
                           "expected_label": c["expected_label"], "run_file": done[c["sms"]][0]}
                          for c in cases.values() if c["sms"] in done]}
    (OUT / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"manifest: {len(manifest['cases'])} cases")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="cmd", required=True)
    run = sub.add_parser("run")
    run.add_argument("--url", default="http://127.0.0.1:8099")
    run.add_argument("--sleep", type=float, default=20, help="seconds between cases")
    run.add_argument("--max-retries", type=int, default=3)
    run.add_argument("--only")
    run.set_defaults(fn=cmd_run)
    sub.add_parser("report").set_defaults(fn=cmd_report)
    approve = sub.add_parser("approve")
    approve.add_argument("--all", action="store_true")
    approve.add_argument("--ids")
    approve.add_argument("--exclude")
    approve.add_argument("--force", action="store_true")
    approve.set_defaults(fn=cmd_approve)
    args = parser.parse_args()
    if args.cmd == "approve" and not (args.all or args.ids):
        parser.error("approve needs --all or --ids")
    sys.exit(args.fn(args) or 0)


if __name__ == "__main__":
    main()
