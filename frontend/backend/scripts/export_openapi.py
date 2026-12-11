"""Run from backend/: python scripts/export_openapi.py [--check]."""

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.config import Settings  # noqa: E402
from app.main import create_app  # noqa: E402

target = Path(__file__).resolve().parents[1] / "openapi.json"
content = json.dumps(create_app(Settings()).openapi(), ensure_ascii=False, indent=2) + "\n"
if "--check" in sys.argv:
    if not target.exists() or target.read_text(encoding="utf-8") != content:
        raise SystemExit("OpenAPI drift: run python scripts/export_openapi.py")
else:
    target.write_text(content, encoding="utf-8")
