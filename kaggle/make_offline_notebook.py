"""
Generate a Kaggle notebook that runs ONE model over the dataset using pre-collected web
evidence (scripts/collect_evidence.py). The notebook never contacts the dataset's URLs:
internet is used only to install Ollama/pip packages and download the model.

The same model is served on both T4 GPUs (one Ollama server each) to double throughput.

    python kaggle/make_offline_notebook.py --user <user> --model gemma3:12b --slug smishx-gemma3
    kaggle kernels push -p kaggle/build/smishx-gemma3
"""

import argparse
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent

CELLS = [
    ("md", """# SmishX offline benchmark: {MODEL}

Runs the SmishX pipeline (prompts unchanged) with **{MODEL}** over the 1,200-message dataset.
All web evidence (redirects, page text, WHOIS, screenshots) is read from the private dataset
`{user}/smishx-evidence`, collected beforehand on a local machine. **This notebook makes no
request to any URL from the dataset**; internet is used only to install Ollama and pull the model."""),
    ("code", """MODEL = "{MODEL}"
START = {START}                # first dataset row (0-based)
LIMIT = {LIMIT}                # rows to run (None = all)
WORKERS_PER_GPU = 3            # parallel requests per Ollama server
CONTEXT_LENGTH = 8192
TIME_BUDGET_HOURS = 11.0       # sessions stop at 12 h"""),
    ("code", """import os, shutil, subprocess, glob, json, time, urllib.request
def find_dir(marker):
    hits = sorted(glob.glob(f'/kaggle/input/**/{marker}', recursive=True), key=len)
    if not hits: raise SystemExit(f'{marker} not found under /kaggle/input')
    return os.path.dirname(hits[0])
SRC = find_dir('main.py')
EVIDENCE = find_dir('index.json')
WORK = '/kaggle/working/smishx'
shutil.copytree(SRC, WORK, dirs_exist_ok=True)
os.chdir(WORK)
RESULTS = '/kaggle/working/results'
os.makedirs(RESULTS, exist_ok=True)
print('code', SRC, '| evidence', EVIDENCE, len(json.load(open(f'{EVIDENCE}/index.json'))), 'url keys')"""),
    ("code", """%%bash
set -e
pip install -q python-whois openai python-dotenv pillow
apt-get -qq update >/dev/null && apt-get -qq install -y zstd >/dev/null
curl -fsSL https://ollama.com/install.sh | sh >/dev/null 2>&1 || true
ollama --version
nvidia-smi --query-gpu=index,name,memory.total --format=csv"""),
    ("code", """PORTS = [11434, 11435]           # one Ollama server per GPU, same model
for gpu, port in enumerate(PORTS):
    env = dict(os.environ, CUDA_VISIBLE_DEVICES=str(gpu), OLLAMA_HOST=f'127.0.0.1:{port}',
               OLLAMA_CONTEXT_LENGTH=str(CONTEXT_LENGTH), OLLAMA_NUM_PARALLEL=str(WORKERS_PER_GPU),
               OLLAMA_KEEP_ALIVE='24h')
    log = open(f'/kaggle/working/ollama_{port}.log', 'w')
    subprocess.Popen(['ollama', 'serve'], env=env, stdout=log, stderr=log)
for port in PORTS:
    for _ in range(60):
        try:
            urllib.request.urlopen(f'http://127.0.0.1:{port}/api/version'); break
        except Exception:
            time.sleep(2)
subprocess.run(['ollama', 'pull', MODEL], env=dict(os.environ, OLLAMA_HOST='127.0.0.1:11434'),
               check=True, stdout=subprocess.DEVNULL)
print('pulled', MODEL)"""),
    ("code", """# Workers: shard k talks to GPU k % 2. Resumable (finished rows are skipped).
SAFE = MODEL.replace(':', '_').replace('/', '_')
N = WORKERS_PER_GPU * len(PORTS)
runs = []
for k in range(N):
    out = f'{RESULTS}/{SAFE}.shard{k}.jsonl'
    cmd = ['python', 'experiments/run_benchmark.py', '--model', MODEL,
           '--base-url', f'http://127.0.0.1:{PORTS[k % len(PORTS)]}/v1',
           '--evidence-dir', EVIDENCE, '--out', out, '--workdir', f'/kaggle/working/analysis/{SAFE}',
           '--shard', str(k), '--num-shards', str(N), '--start', str(START),
           '--time-budget-hours', str(TIME_BUDGET_HOURS)]
    if LIMIT:
        cmd += ['--limit', str(LIMIT)]
    runs.append(subprocess.Popen(cmd, env=dict(os.environ, LLM_API_KEY='ollama'),
                                 stdout=open(out.replace('.jsonl', '.log'), 'a'), stderr=subprocess.STDOUT))
print('started', N, 'workers')

def count():
    return sum(sum(1 for _ in open(f)) for f in glob.glob(f'{RESULTS}/{SAFE}.shard*.jsonl'))
while any(p.poll() is None for p in runs):
    time.sleep(60)
    mi = dict(l.split(':', 1) for l in open('/proc/meminfo'))
    used = (int(mi['MemTotal'].split()[0]) - int(mi['MemAvailable'].split()[0])) // 1024
    peak = open('/sys/fs/cgroup/memory.peak').read().strip() if os.path.exists('/sys/fs/cgroup/memory.peak') else '?'
    peak = int(peak) // 2**20 if peak.isdigit() else peak
    print(time.strftime('%H:%M'), 'done', count(), '| ram MB', used, '| cgroup peak MB', peak, flush=True)
print('finished', count(), [p.returncode for p in runs])"""),
    ("code", """!python experiments/evaluate.py {RESULTS}/*.jsonl | tee {RESULTS}/metrics.txt"""),
    ("code", """# Keep analysis JSON (prompts, evidence, explanations); drop copied screenshots
!cd /kaggle/working && tar --exclude='*.png' -czf results/analysis_json.tar.gz analysis && rm -rf analysis
!ls -la /kaggle/working/results"""),
]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--user", required=True)
    ap.add_argument("--model", required=True)
    ap.add_argument("--slug", required=True)
    ap.add_argument("--start", type=int, default=0)
    ap.add_argument("--limit", type=int, default=None)
    args = ap.parse_args()

    cells = []
    for kind, src in CELLS:
        src = (src.replace("{user}", args.user).replace("{MODEL}", args.model)
               .replace("{START}", str(args.start)).replace("{LIMIT}", str(args.limit)))
        cell = {"cell_type": "markdown" if kind == "md" else "code", "metadata": {},
                "source": src.splitlines(keepends=True)}
        if kind == "code":
            cell.update(execution_count=None, outputs=[])
        cells.append(cell)
    nb = {"cells": cells, "nbformat": 4, "nbformat_minor": 5,
          "metadata": {"kernelspec": {"name": "python3", "display_name": "Python 3", "language": "python"},
                       "language_info": {"name": "python"}}}
    out = HERE / "build" / args.slug
    out.mkdir(parents=True, exist_ok=True)
    (out / f"{args.slug}.ipynb").write_text(json.dumps(nb, indent=1), encoding="utf-8")
    meta = {
        "id": f"{args.user}/{args.slug}", "title": args.slug, "code_file": f"{args.slug}.ipynb",
        "language": "python", "kernel_type": "notebook", "is_private": True,
        "enable_gpu": True, "enable_internet": True, "machine_shape": "NvidiaTeslaT4",
        "dataset_sources": [f"{args.user}/smishx-code", f"{args.user}/smishx-evidence"],
        "kernel_sources": [], "competition_sources": [],
    }
    (out / "kernel-metadata.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print("wrote", out)


if __name__ == "__main__":
    main()
