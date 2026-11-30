# Running SmishX on Kaggle with open models

> **Important (2026-11-27):** an earlier Kaggle account was banned while notebooks fetched
> the dataset's live phishing URLs from Kaggle. Never fetch dataset URLs from a cloud
> notebook. Collect the web evidence locally first, then run models offline on it:
>
> ```bash
> bash scripts/setup_crawler.sh
> python scripts/collect_evidence.py            # on a local machine; writes evidence/
> python experiments/run_benchmark.py --model <m> --evidence-dir evidence   # no URL contacted
> ```

The SmishX pipeline (`main.py`, prompts unchanged) runs on Kaggle's free 2× T4 GPUs
with two open vision models served by Ollama, one per GPU, in parallel:

| Model | Ollama tag | GPU |
|---|---|---|
| Gemma 3 12B | `gemma3:12b` | 0 |
| Qwen3-VL 8B Instruct | `qwen3-vl:8b-instruct` | 1 |

The model and endpoint come from `LLM_MODEL` / `LLM_BASE_URL` (see `config.py`).
The defaults still reproduce the paper's setup (`gpt-4o` on OpenAI).

## Steps

1. **Kaggle token**: the CLI reads `~/.kaggle/access_token`. Your phone must be
   verified for GPU and internet.
2. **Upload code + data** as the private dataset `<user>/smishx-code`:
   ```bash
   bash kaggle/build_dataset.sh <user>          # first time
   bash kaggle/build_dataset.sh <user> update   # after code changes
   ```
3. **Generate the notebook and push it.** Pushing starts a run in the background:
   ```bash
   python kaggle/make_notebook.py --user <user> --slug smishx-ollama-full
   kaggle kernels push -p kaggle/notebook
   ```
4. **Check progress:**
   ```bash
   kaggle kernels status <user>/smishx-ollama-full
   ```
5. **Download the results** when the status is `COMPLETE`:
   ```bash
   kaggle kernels output <user>/smishx-ollama-full -p experiments/results/kaggle_run1
   python experiments/evaluate.py experiments/results/kaggle_run1/results/*.jsonl
   ```

## Resuming an unfinished run

Each run stops cleanly after `TIME_BUDGET_HOURS` (11 h), before Kaggle's 12 h limit.
If not all 1,200 messages are done:

1. Upload the partial `results/*.jsonl` files as a dataset named `smishx-results`.
2. Add `smishx-results` to `dataset_sources` in `kaggle/notebook/kernel-metadata.json`.
3. Push again. Messages already in the JSONL files are skipped.

## Differences from the paper's setup (record these in the experiment log)

- **Models:** Gemma 3 12B and Qwen3-VL 8B (4-bit Ollama builds) instead of GPT-4o.
- **Brand search:** turned off unless the `GOOGLE_CLOUD_API_KEY` and
  `GOOGLE_SEARCH_ENGINE_ID` Kaggle Secrets are set.
- **Jina:** the keyless reader is used unless the `JINA_API_KEY` secret is set.
- **Timeouts:** network calls have timeouts so a batch run can't hang. The original
  code had none.
- **Retries:** if a model's JSON is missing the expected keys (e.g. an empty `{}`),
  the same prompt is retried up to 2 more times, and the last retry turns JSON mode
  off (some models return `{}` in JSON mode for certain messages).
- **Screenshot size:** screenshots are scaled like OpenAI does (fit 2048×2048, then shortest side ≤ 768) before the vision
  call, as OpenAI's API does. Full-page screenshots otherwise exhausted Kaggle's RAM.
- **Context length:** Ollama's context length is set to 16,384 tokens.
- **Link rot:** URLs are fetched live in 2026, and many 2022–2024 phishing links are
  now dead.
- **Errors:** if a model returns invalid JSON in the first (extraction) step, the
  message is recorded as an error rather than a prediction. `evaluate.py` reports
  these separately.

## Split run (no Kaggle secret needed)

Kaggle allows **2 batch GPU sessions at once** and refuses further pushes (it doesn't
queue them). The run without checkpoints is split into 4 notebooks of 300 messages,
`<user>/smishx-part1` to `smishx-part4` (rows 0–299, 300–599, 600–899, 900–1199):

```bash
for n in 1 2 3 4; do
  python kaggle/make_notebook.py --user <user> --slug smishx-part$n --start $(( (n-1)*300 )) --limit 300
  mkdir -p kaggle/build/part$n && mv kaggle/notebook/smishx-part$n.ipynb kaggle/build/part$n/ \
    && cp kaggle/notebook/kernel-metadata.json kaggle/build/part$n/
done
kaggle kernels push -p kaggle/build/part1
kaggle kernels push -p kaggle/build/part2
caffeinate -i bash kaggle/push_when_free.sh 3 4   # pushes 3 and 4 when a slot frees up
```

Live log of a running part: `kaggle kernels logs <user>/smishx-part1`.

Collect and score all parts:

```bash
for n in 1 2 3 4; do kaggle kernels output <user>/smishx-part$n -p experiments/results/split/part$n; done
python experiments/evaluate.py experiments/results/split/part*/results/*.jsonl
```

If a part is cancelled, push only that part again.
