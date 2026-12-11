# SmishX Documentation Index

Welcome to the technical and scientific documentation directory for the **SmishX Research Reproduction Project**. This hub guides researchers, software engineers, and collaborators through the paper's theory, system architecture, reproduction methodology, and operational procedures.

---

## 1. Documentation Map

| Document | Primary Focus | When to Read | Related Files / Tasks |
| :--- | :--- | :--- | :--- |
| **[paper-summary.md](paper-summary.md)** | Core research paper synthesis, claims, and findings | First document to read during onboarding | SOUPS 2025 Paper, `UserStudy/` |
| **[methodology.md](methodology.md)** | Detection methodology, external evidence collection, CoT logic, and evaluation metrics | Before running or designing benchmark experiments | `main.py`, `data/dataset.csv`, `experiments/` |
| **[architecture.md](architecture.md)** | Code implementation, modules, execution flow, and external service interactions | Before modifying code or debugging execution pipeline | `main.py`, `crawler.js`, `config.py` |
| **[reproduction-plan.md](reproduction-plan.md)** | 4-phase reproduction roadmap, milestones, deliverables, and comparison tables | When planning tasks or reporting milestone progress | Project Board, GitHub Issues, `experiments/` |
| **[setup-guide.md](setup-guide.md)** | Step-by-step developer environment setup, credentials, and verification | Immediately after cloning the repository | `requirements.txt`, `.env.example`, `scripts/` |
| **[troubleshooting.md](troubleshooting.md)** | Diagnostic matrix for errors, API issues, Node.js crawler, and WHOIS failures | When encountering runtime errors or blocked execution | `main.py`, `crawler.js`, `scripts/check_environment.py` |

---

## 2. Recommended Reading Order for New Team Members

To get up to speed efficiently, we recommend following this 4-step sequence:

```mermaid
flowchart LR
    A["Step 1: paper-summary.md<br/>(Understand paper goals & claims)"] --> B["Step 2: setup-guide.md<br/>(Configure environment & API keys)"]
    B --> C["Step 3: architecture.md & methodology.md<br/>(Understand codebase & pipeline)"]
    C --> D["Step 4: reproduction-plan.md<br/>(Pick an assigned milestone task)"]
```

1. **Step 1: Scientific Context**
   Start with [paper-summary.md](paper-summary.md) to understand why SmishX was developed, how it combines LLM reasoning with explainability, and what results the authors claimed.
2. **Step 2: Environment Configuration**
   Follow [setup-guide.md](setup-guide.md) to install dependencies, run the diagnostic script (`scripts/check_environment.py`), and verify that tests pass offline.
3. **Step 3: Code and Pipeline Deep Dive**
   Read [architecture.md](architecture.md) and [methodology.md](methodology.md) to trace how an SMS message moves from raw string to multi-source external augmentation, LLM prompt construction, and final user-friendly output.
4. **Step 4: Roadmap & Execution**
   Consult [reproduction-plan.md](reproduction-plan.md) and pick an active milestone task from the GitHub Project board. If errors occur, reference [troubleshooting.md](troubleshooting.md).
