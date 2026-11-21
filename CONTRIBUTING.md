# Contributing to SmishX Research Reproduction

Welcome to the **SmishX Reproduction Project** team. This guide outlines our collaborative research workflow, coding standards, branch conventions, and scientific integrity expectations.

---

## 1. Onboarding Workflow

New researchers and collaborators should follow these eight steps to get started:

1. **Accept Invitation**: Accept the GitHub repository invitation to [SmishX-Paper](https://github.com/HDT-0103/SmishX-Paper).
2. **Clone the Repository**:
   ```bash
   git clone https://github.com/HDT-0103/SmishX-Paper.git
   cd SmishX-Paper
   ```
3. **Set Up the Environment**: Follow [docs/setup-guide.md](docs/setup-guide.md) to configure Python 3.9/3.10 and credentials securely.
4. **Read Foundation Documents**:
   - Read [README.md](README.md) for project goals.
   - Read [docs/paper-summary.md](docs/paper-summary.md) for paper background.
   - Read [docs/reproduction-plan.md](docs/reproduction-plan.md) for the milestone roadmap.
5. **Find or Create an Issue**: Check the GitHub Project board and pick an unassigned issue, or create one using the appropriate issue template.
6. **Create a Dedicated Branch**: Branch off `main` using our naming conventions (see below).
7. **Complete the Task**: Implement the required code, experiment, or documentation.
8. **Open a Pull Request**: Submit a PR using the repository PR template, request review, and address comments.

---

## 2. Branch Naming Conventions

All branches must start with a recognized category prefix followed by a hyphen-separated descriptor:

| Prefix | Category | Examples |
| :--- | :--- | :--- |
| `docs/` | Documentation, paper summaries, guides | `docs/paper-methodology`, `docs/setup-guide` |
| `feat/` | New functionality, tooling, runners | `feat/dataset-loader`, `feat/batch-evaluator` |
| `fix/` | Bug fixes, syntax corrections, parsing errors | `fix/api-configuration`, `fix/redirect-exception` |
| `exp/` | Experimental runs and benchmark logs | `exp/baseline-evaluation`, `exp/ablation-screenshot` |
| `chore/` | CI/CD, dependency updates, maintenance | `chore/update-ci`, `chore/clean-gitignore` |

---

## 3. Commit Message Conventions

We adhere to the Conventional Commits specification. Messages should be concise, lowercase, and imperative:

- `docs: summarize evaluation methodology`
- `feat: add dataset validation script`
- `fix: handle missing environment variable`
- `exp: add baseline experiment configuration`
- `chore: update repository setup`

---

## 4. Pull Request Rules

- **No Direct Pushes to `main`**: All code must arrive on `main` through reviewed Pull Requests.
- **Link Issues**: Reference related GitHub issues (e.g., `Closes #12`).
- **PR Scope**: Keep PRs small, isolated, and focused on a single logical change.
- **Peer Review**: Every PR must be reviewed and approved by at least one teammate prior to merge.
- **Credential Protection**: **NEVER** commit API keys, `.env` files, or private tokens. Automated checks will flag potential leaks.
- **Green CI Required**: Do not merge PRs with failing CI checks without explicit documented justification and issue tracking.

---

## 5. Research Integrity & Scientific Standards

As a research team reproducing peer-reviewed scientific literature:

1. **Clear Distinction**: Explicitly distinguish reproduced results from paper-reported metrics. Never conflate the two.
2. **No Data Tampering**: Never modify dataset labels, remove ambiguous rows, or alter splits silently. Any necessary preprocessing must be scripted and version-controlled.
3. **Reproducibility Manifests**: Every benchmark must include an experiment configuration in `experiments/configs/` and a completed log in `experiments/results/`.
4. **Document Failures**: Negative results, crashes, model hallucinations, and API rate limits are valuable scientific data. Record them honestly in experiment logs.
5. **Traceable Citations**: Always cite specific sections, tables, or equation numbers from the SOUPS 2025 paper when making technical claims.

---

## 6. Definition of Done (DoD)

A reproduction or engineering task is marked **Done** only when:

- [ ] All issue acceptance criteria have been satisfied.
- [ ] Code follows existing project conventions and syntax checks pass.
- [ ] Smoke tests run without network dependencies and pass: `python tests/test_smoke.py`.
- [ ] Environment diagnostic reports healthy: `python scripts/check_environment.py`.
- [ ] Associated documentation in `docs/` or `experiments/` has been updated.
- [ ] PR description includes validation evidence and has been approved by a peer.
