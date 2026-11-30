"""
Collect SmishX's web evidence ONCE, on a local machine, so that model runs (e.g. on a
cloud GPU) never contact the URLs in the dataset.

For every URL found in data/dataset.csv it stores what the original pipeline fetches:
final URL after redirects, redirect chain, Jina reader text (first 10,000 chars), WHOIS
and a full-page screenshot. Uses the same functions as main.py, so the evidence is
identical to what a live run would see at collection time.

    python scripts/collect_evidence.py                  # all URLs, resumable
    python scripts/collect_evidence.py --limit 10       # quick test

Output (default evidence/):
    index.json             url_key -> record id   (both the SMS URL and its final URL)
    urls/<id>.json         evidence record
    screens/<id>.png       screenshot (if the page loaded)

SAFETY: this opens real phishing links. Chrome runs headless and sandboxed with downloads
blocked, but run it on a machine/network where that is acceptable (e.g. a VM or a
separate network), never on one holding sensitive data.
"""

import argparse
import csv
import hashlib
import json
import os
import re
import subprocess
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

import requests

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO))
import config  # noqa: E402
from main import SMSPhishingDetector  # noqa: E402

# URLs as they appear in SMS: with scheme, www., or bare domain (+ optional path)
URL_RE = re.compile(
    r"(?<![\w.])"
    r"((?:https?://)?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}(?::\d+)?(?:/[^\s<>\"']*)?)",
    re.IGNORECASE,
)
# Bare domains (no scheme, no www.) are only accepted when written in lowercase and
# either using a common TLD or followed by a path; this avoids fetching word pairs such
# as "Hello.How" or "k.are" that happen to look like domains.
COMMON_TLD = {"com", "net", "org", "info", "biz", "io", "co", "uk", "in", "us", "me", "ly", "gl",
              "link", "app", "ai", "xyz", "site", "online", "top", "club", "page", "ru", "cn",
              "de", "fr", "au", "ca", "tk", "ml", "ga", "cf", "gq", "cc", "tv", "ws", "to", "su",
              "live", "shop", "store", "vip", "work", "click", "icu", "buzz", "life", "world"}


def extract_urls(sms):
    out = []
    for m in URL_RE.finditer(sms):
        u = m.group(1).rstrip(".,;:!?)]}'\"")
        host = u.split("://", 1)[-1].split("/", 1)[0].split(":")[0]
        tld = host.rsplit(".", 1)[-1].lower()
        has_scheme_or_www = "://" in u or host.lower().startswith("www.")
        if m.start() > 0 and sms[m.start() - 1] == "@" and not has_scheme_or_www:
            continue  # e-mail address
        if not has_scheme_or_www:
            has_path = "/" in u.split("://", 1)[-1]
            if host != host.lower() or not (tld in COMMON_TLD or has_path):
                continue
        if re.fullmatch(r"[\d.]+", host) and not has_scheme_or_www:
            continue  # amounts like 1.50
        out.append(u)
    return out


jina_lock = threading.Lock()
jina_last = [0.0]


def jina_fetch(url, key):
    """Raw Jina reader text (as main.py fetches it), with polite rate limiting."""
    headers = {}
    if key and not key.startswith("your_"):
        headers["Authorization"] = f"Bearer {key}"
    for attempt in range(5):
        with jina_lock:  # keyless Jina allows ~20 requests/min
            wait = jina_last[0] + (0.5 if headers else 3.2) - time.time()
            if wait > 0:
                time.sleep(wait)
            jina_last[0] = time.time()
        try:
            r = requests.get(f"https://r.jina.ai/{url}", headers=headers, timeout=60)
        except requests.RequestException:
            return None
        if r.status_code == 429:
            time.sleep(20 * (attempt + 1))
            continue
        return r.text[:10000]
    return None


def collect_one(det, url, out_dir, jina_key, crawler):
    rid = hashlib.sha1(SMSPhishingDetector.url_key(url).encode()).hexdigest()[:16]
    rec_path = out_dir / "urls" / f"{rid}.json"
    if rec_path.exists():
        return rid, json.loads(rec_path.read_text(encoding="utf-8"))
    norm = det._normalize_url(url)
    final = det._expand_url(norm)
    rec = {
        "url": url,
        "normalized_url": norm,
        "final_url": final,
        "redirect_chain": det._get_redirect_chain(norm),
        "jina_content": jina_fetch(final or norm, jina_key),
        "domain_info": det._get_domain_info(norm),
        "screenshot": None,
        "collected_at": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
    }
    shot = out_dir / "screens" / f"{rid}.png"
    try:
        subprocess.run(["node", crawler, final or norm, str(shot)], check=True,
                       capture_output=True, text=True, timeout=120)
        if shot.exists():
            rec["screenshot"] = f"screens/{rid}.png"
    except (subprocess.SubprocessError, OSError):
        pass
    rec_path.write_text(json.dumps(det._prepare_for_json_serialization(rec), ensure_ascii=False,
                                   default=str), encoding="utf-8")
    return rid, rec


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dataset", default=str(REPO / "data" / "dataset.csv"))
    ap.add_argument("--out", default=str(REPO / "evidence"))
    ap.add_argument("--workers", type=int, default=3)
    ap.add_argument("--limit", type=int, default=None, help="Only the first N URLs")
    args = ap.parse_args()

    out = Path(args.out)
    (out / "urls").mkdir(parents=True, exist_ok=True)
    (out / "screens").mkdir(exist_ok=True)
    crawler = str(REPO / config.crawler_script)
    det = SMSPhishingDetector("unused", config.jina_api_key, "", "")

    with open(args.dataset, encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    urls, per_msg = [], {}
    for i, r in enumerate(rows):
        found = extract_urls(r["SMS"])
        per_msg[i] = found
        for u in found:
            if SMSPhishingDetector.url_key(u) not in {SMSPhishingDetector.url_key(x) for x in urls}:
                urls.append(u)
    if args.limit:
        urls = urls[:args.limit]
    print(f"{len(urls)} unique URLs in {sum(1 for v in per_msg.values() if v)} messages "
          f"(dataset if_URL=1: {sum(1 for r in rows if r['if_URL'].startswith('1'))})", flush=True)

    index_path = out / "index.json"
    index = json.loads(index_path.read_text()) if index_path.exists() else {}
    t0, done = time.time(), 0
    with ThreadPoolExecutor(args.workers) as ex:
        futs = {ex.submit(collect_one, det, u, out, config.jina_api_key, crawler): u for u in urls}
        for fut in as_completed(futs):
            u = futs[fut]
            try:
                rid, rec = fut.result()
            except Exception as e:  # keep going
                print(f"FAILED {u}: {e}", flush=True)
                continue
            index[SMSPhishingDetector.url_key(u)] = rid
            for k in ("normalized_url", "final_url"):
                if rec.get(k):
                    index.setdefault(SMSPhishingDetector.url_key(rec[k]), rid)
            done += 1
            if done % 10 == 0 or done == len(urls):
                index_path.write_text(json.dumps(index, indent=1))
                print(f"[{done}/{len(urls)}] {time.time() - t0:.0f}s", flush=True)
    index_path.write_text(json.dumps(index, indent=1))
    (out / "messages.json").write_text(json.dumps(per_msg, indent=1))

    recs = [json.loads(p.read_text(encoding="utf-8")) for p in (out / "urls").glob("*.json")]
    print("summary:", {
        "urls": len(recs),
        "resolved (final_url)": sum(1 for r in recs if r.get("final_url")),
        "jina text": sum(1 for r in recs if r.get("jina_content")),
        "whois": sum(1 for r in recs if r.get("domain_info") not in (None, "non")),
        "screenshots": sum(1 for r in recs if r.get("screenshot")),
    })


if __name__ == "__main__":
    main()
