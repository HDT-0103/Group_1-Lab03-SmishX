---
title: SmishX Backend
emoji: 🛡️
colorFrom: indigo
colorTo: gray
sdk: docker
app_port: 7860
pinned: false
short_description: Async API for SmishX SMS phishing analysis (LLM agent)
---

# SmishX backend (API only)

Backend of the SmishX SMS phishing analyser (SOUPS 2025 pipeline). It has no web interface:
the web app calls it with a bearer token.

- `GET /v1/health`: public.
- `GET /v1/engine`, `GET /v1/models`, `POST /v1/analyses`, `GET|DELETE /v1/analyses/{id}`: need the token.

Contract: `docs/api-contract.md` in the project repository. Messages are not logged or stored;
results are deleted after one hour. Please do not send real personal messages to test it.
