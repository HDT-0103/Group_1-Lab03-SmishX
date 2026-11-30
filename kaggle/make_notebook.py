"""
Generate the Kaggle notebook that runs the SmishX benchmark with two Ollama
models in parallel (one per T4 GPU).

    python kaggle/make_notebook.py --user <kaggle-username>
then see kaggle/README.md for the push commands.
"""

import argparse
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent

CELLS = [
    ("md", """# SmishX benchmark with open models (Ollama)

Runs the unchanged SmishX pipeline over the 1,200-message dataset with two open
vision models, one per T4 GPU, in parallel. Code and data come from the private
dataset `{user}/smishx-code`. Results are written to `/kaggle/working/results/`.

Optional Kaggle Secrets (Add-ons -> Secrets): `JINA_API_KEY`, `GOOGLE_CLOUD_API_KEY`,
`GOOGLE_SEARCH_ENGINE_ID`. Without Google keys brand search is disabled; without a
Jina key the keyless (rate-limited) Jina reader is used.

Required for full runs: Kaggle Secret `KAGGLE_API_TOKEN` (your Kaggle API token). Every
30 minutes the results are saved as a new version of the private dataset
`{user}/smishx-results`, so a cancelled run loses at most 30 minutes. Attach that
dataset as input and push again to resume."""),
    ("code", """MODELS = {MODELS}            # one model per GPU / Ollama server
TIME_BUDGET_HOURS = 11.0       # Kaggle sessions stop at 12 h; leave time to save
START = {START}                    # first dataset row (0-based) for this part
LIMIT = {LIMIT}                   # rows in this part (None = to the end)
WORKERS_PER_MODEL = 3          # parallel workers per model, sharing one GPU
CONTEXT_LENGTH = 8192          # per request; enough for the longest SmishX prompts
CHECKPOINT_MINUTES = {CKPT}
RESULTS_DATASET = '{user}/smishx-results'"""),
    ("code", """import os, shutil, subprocess, glob, json, time
CODE_SRC = glob.glob('/kaggle/input/**/smishx-code', recursive=True) or glob.glob('/kaggle/input/smishx-code*')
SRC = next(p for p in CODE_SRC + glob.glob('/kaggle/input/*') if os.path.exists(os.path.join(p, 'main.py')))
WORK = '/kaggle/working/smishx'
shutil.copytree(SRC, WORK, dirs_exist_ok=True)
os.chdir(WORK)
RESULTS = '/kaggle/working/results'
os.makedirs(RESULTS, exist_ok=True)
# Resume: copy earlier partial results if attached as a dataset named smishx-results
for f in glob.glob('/kaggle/input/**/smishx-results/**/*.jsonl', recursive=True):
    dst = os.path.join(RESULTS, os.path.basename(f))
    if not os.path.exists(dst):
        shutil.copy(f, dst); print('resuming from', f)
print(SRC, os.listdir(WORK))"""),
    ("code", """# Optional API keys from Kaggle Secrets
try:
    from kaggle_secrets import UserSecretsClient
    sc = UserSecretsClient()
    for k in ['JINA_API_KEY', 'GOOGLE_CLOUD_API_KEY', 'GOOGLE_SEARCH_ENGINE_ID', 'KAGGLE_API_TOKEN']:
        try:
            os.environ[k] = sc.get_secret(k); print(k, 'loaded')
        except Exception:
            print(k, 'not set')
except Exception as e:
    print('Kaggle secrets unavailable:', e)
# Checkpointing needs the Kaggle token; stop now rather than risk losing a long run.
if not os.environ.get('KAGGLE_API_TOKEN') and not LIMIT:
    raise SystemExit('Add the KAGGLE_API_TOKEN secret (Add-ons -> Secrets) so results can be checkpointed.')"""),
    ("code", """%%bash
pip install -q -U kaggle
kaggle --version"""),
    ("code", """%%bash
set -e
pip install -q python-whois openai python-dotenv pillow
apt-get -qq update >/dev/null && apt-get -qq install -y zstd >/dev/null
curl -fsSL https://ollama.com/install.sh | sh >/dev/null 2>&1 || true
ollama --version
nvidia-smi --query-gpu=index,name,memory.total --format=csv"""),
    ("code", """import urllib.request
procs = []
def start_ollama(gpu, port):
    env = dict(os.environ, CUDA_VISIBLE_DEVICES=str(gpu), OLLAMA_HOST=f'127.0.0.1:{port}',
               OLLAMA_CONTEXT_LENGTH=str(CONTEXT_LENGTH), OLLAMA_NUM_PARALLEL=str(WORKERS_PER_MODEL),
               OLLAMA_KEEP_ALIVE='24h')
    log = open(f'/kaggle/working/ollama_{port}.log', 'w')
    procs.append(subprocess.Popen(['ollama', 'serve'], env=env, stdout=log, stderr=log))
def wait_up(port):
    for _ in range(60):
        try:
            urllib.request.urlopen(f'http://127.0.0.1:{port}/api/version'); return True
        except Exception:
            time.sleep(2)
    raise RuntimeError(f'ollama on {port} did not start')

PORTS = [11434 + i for i in range(len(MODELS))]
for gpu, port in enumerate(PORTS):
    start_ollama(gpu, port)
for port, model in zip(PORTS, MODELS):
    wait_up(port)
    subprocess.run(['ollama', 'pull', model], env=dict(os.environ, OLLAMA_HOST=f'127.0.0.1:{port}'),
                   check=True, stdout=subprocess.DEVNULL)
    print('pulled', model, 'on', port)"""),
    ("code", """%%bash
# Node.js + Chrome libraries for the Puppeteer screenshot crawler
set -e
if ! command -v node >/dev/null || [ "$(node -v | cut -c2- | cut -d. -f1)" -lt 18 ]; then
  curl -fsSL https://nodejs.org/dist/v22.11.0/node-v22.11.0-linux-x64.tar.xz | tar -xJ -C /opt
  ln -sf /opt/node-v22.11.0-linux-x64/bin/* /usr/local/bin/
fi
# Install one by one: Ubuntu 24.04 renamed several (e.g. libasound2 -> libasound2t64)
for p in libnss3 libatk1.0-0t64 libatk1.0-0 libatk-bridge2.0-0t64 libatk-bridge2.0-0 libcups2t64 libcups2 \\
         libdrm2 libxkbcommon0 libxcomposite1 libxdamage1 libxfixes3 libxrandr2 libgbm1 \\
         libasound2t64 libasound2 libpango-1.0-0 libcairo2 libxshmfence1 libgtk-3-0t64 fonts-liberation; do
  apt-get -qq install -y $p >/dev/null 2>&1 || echo "skip $p"
done
node -v
bash scripts/setup_crawler.sh >/dev/null 2>&1
if node crawler_proj/crawler.js https://example.com /tmp/test.png; then echo SCREENSHOT_OK; else echo 'SCREENSHOT TEST FAILED - screenshots will be recorded as non'; node crawler_proj/crawler.js https://example.com /tmp/test.png 2>&1 | grep -iE 'error while loading|\\.so' | head -5; fi"""),
    ("code", """# Run both models in parallel (one Ollama server per GPU, several workers each); resumable.
def safe_name(m): return m.replace(':', '_').replace('/', '_')
runs = []
for port, model in zip(PORTS, MODELS):
    for k in range(WORKERS_PER_MODEL):
        out = f'{RESULTS}/{safe_name(model)}.shard{k}.jsonl'
        cmd = ['python', 'experiments/run_benchmark.py', '--model', model,
               '--base-url', f'http://127.0.0.1:{port}/v1', '--out', out,
               '--workdir', f'/kaggle/working/analysis/{safe_name(model)}',
               '--shard', str(k), '--num-shards', str(WORKERS_PER_MODEL),
               '--time-budget-hours', str(TIME_BUDGET_HOURS)]
        cmd += ['--start', str(START)]
        if LIMIT:
            cmd += ['--limit', str(LIMIT)]
        log = open(out.replace('.jsonl', '.log'), 'a')
        runs.append((model, subprocess.Popen(cmd, env=dict(os.environ, LLM_API_KEY='ollama'),
                                             stdout=log, stderr=subprocess.STDOUT)))
    print('started', WORKERS_PER_MODEL, 'workers for', model)

def checkpoint(note):
    \"\"\"Save results as a new version of the private results dataset.\"\"\"
    if not os.environ.get('KAGGLE_API_TOKEN'):
        return
    d = '/kaggle/tmp/ckpt'
    shutil.rmtree(d, ignore_errors=True); os.makedirs(d)
    for f in glob.glob(f'{RESULTS}/*.jsonl') + glob.glob(f'{RESULTS}/*.log') + glob.glob(f'{RESULTS}/*.txt') + glob.glob(f'{RESULTS}/*.tar.gz'):
        shutil.copy(f, d)
    json.dump({'title': 'smishx-results', 'id': RESULTS_DATASET, 'licenses': [{'name': 'other'}]},
              open(f'{d}/dataset-metadata.json', 'w'))
    r = subprocess.run(['kaggle', 'datasets', 'version', '-p', d, '-m', note, '-q'],
                       capture_output=True, text=True)
    print('checkpoint', note, 'ok' if r.returncode == 0 else 'FAILED ' + (r.stdout + r.stderr)[-300:], flush=True)

def count(model):
    return sum(sum(1 for _ in open(f)) for f in glob.glob(f'{RESULTS}/{safe_name(model)}.shard*.jsonl'))
last_ckpt = time.time()
while any(p.poll() is None for _, p in runs):
    time.sleep(60)
    print(time.strftime('%H:%M'), {m: count(m) for m in MODELS}, flush=True)
    # Kill any Chrome left over from screenshots killed on timeout (prevents memory build-up)
    subprocess.run(['pkill', '-9', '--older', '300', '-f', 'chrome'], capture_output=True)
    # Diagnostics: RAM/disk use and the message each worker is on
    mi = dict(l.split(':', 1) for l in open('/proc/meminfo'))
    kb = lambda k: int(mi[k].split()[0])
    mem = [f"{(kb('MemTotal') - kb('MemAvailable')) // 1024}/{kb('MemTotal') // 1024} MB",
           f"{shutil.disk_usage('/kaggle/working').used // 2**30} GB"]
    cur = []
    for f in sorted(glob.glob(f'{RESULTS}/*.shard*.log')):
        starts = [l.split('=')[1].strip() for l in open(f, errors='ignore') if l.startswith('start idx=')]
        cur.append(starts[-1] if starts else '-')
    agg = {}
    for l in subprocess.run(['ps', '-eo', 'rss=,comm='], capture_output=True, text=True).stdout.splitlines():
        p = l.split(None, 1)
        if len(p) == 2: agg[p[1][:15]] = agg.get(p[1][:15], 0) + int(p[0]) // 1024
    print('   top MB by command', sorted(agg.items(), key=lambda x: -x[1])[:5], flush=True)
    cg = {}
    for k in ('memory.peak', 'memory.max', 'memory.current'):
        try: cg[k.split('.')[1]] = open('/sys/fs/cgroup/' + k).read().strip()
        except Exception: pass
    cg = {k: (int(v) // 2**20 if v.isdigit() else v) for k, v in cg.items()}
    print('   cgroup MB', cg, flush=True)
    print('   ram', mem[0] if mem else '?', 'disk', mem[1] if len(mem) > 1 else '?', 'current idx', cur, flush=True)
    if time.time() - last_ckpt > CHECKPOINT_MINUTES * 60:
        checkpoint(time.strftime('checkpoint %Y-%m-%d %H:%M') + ' ' + str({m: count(m) for m in MODELS}))
        last_ckpt = time.time()
print('finished', {m: count(m) for m in MODELS}, [p.returncode for _, p in runs])"""),
    ("code", """!python experiments/evaluate.py {RESULTS}/*.jsonl | tee {RESULTS}/metrics.txt"""),
    ("code", """# Keep analysis JSON (prompts, evidence, explanations) but drop the large screenshots
!cd /kaggle/working && tar --exclude='*.png' -czf results/analysis_json.tar.gz analysis && rm -rf analysis smishx/crawler_proj
!ls -la /kaggle/working/results"""),
    ("code", """checkpoint(time.strftime('final %Y-%m-%d %H:%M') + ' ' + str({m: count(m) for m in MODELS}))"""),
]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--user", required=True)
    ap.add_argument("--models", default="gemma3:12b,qwen3-vl:8b-instruct")
    ap.add_argument("--slug", default="smishx-ollama-benchmark")
    ap.add_argument("--checkpoint-minutes", type=int, default=30)
    ap.add_argument("--start", type=int, default=0, help="First dataset row for this part")
    ap.add_argument("--limit", type=int, default=None, help="Messages per model in this part")
    args = ap.parse_args()
    models = [m.strip() for m in args.models.split(",") if m.strip()]

    cells = []
    for kind, src in CELLS:
        src = src.replace("{user}", args.user).replace("{MODELS}", json.dumps(models)).replace("{LIMIT}", str(args.limit)).replace("{START}", str(args.start)).replace("{CKPT}", str(args.checkpoint_minutes))
        cell = {"cell_type": "markdown" if kind == "md" else "code", "metadata": {},
                "source": src.splitlines(keepends=True)}
        if kind == "code":
            cell.update(execution_count=None, outputs=[])
        cells.append(cell)
    nb = {"cells": cells, "nbformat": 4, "nbformat_minor": 5,
          "metadata": {"kernelspec": {"name": "python3", "display_name": "Python 3", "language": "python"},
                       "language_info": {"name": "python"}}}

    out = HERE / "notebook"
    out.mkdir(exist_ok=True)
    (out / f"{args.slug}.ipynb").write_text(json.dumps(nb, indent=1), encoding="utf-8")
    meta = {
        "id": f"{args.user}/{args.slug}",
        "title": args.slug,
        "code_file": f"{args.slug}.ipynb",
        "language": "python",
        "kernel_type": "notebook",
        "is_private": True,
        "enable_gpu": True,
        "enable_internet": True,
        "machine_shape": "NvidiaTeslaT4",
        # smishx-results holds checkpoints; attaching it lets a new run resume
        "dataset_sources": [f"{args.user}/smishx-code", f"{args.user}/smishx-results"],
        "kernel_sources": [],
        "competition_sources": [],
    }
    (out / "kernel-metadata.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print("wrote", out)


if __name__ == "__main__":
    main()
