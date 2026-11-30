#!/usr/bin/env bash
# Install the Puppeteer screenshot crawler where main.py expects it (crawler_proj/crawler.js).
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p crawler_proj
cp crawler.js crawler_proj/crawler.js
cd crawler_proj
[ -f package.json ] || cat > package.json <<'JSON'
{ "name": "smishx-crawler", "private": true, "type": "module" }
JSON
npm install --no-audit --no-fund crawlee@3 puppeteer@23
