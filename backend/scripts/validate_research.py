"""Validate an approved release root without printing artifact contents."""

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.errors import ServiceError  # noqa: E402
from app.research import load_report  # noqa: E402
from app.research_contracts import ResearchArtifact  # noqa: E402

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--schema", action="store_true")
parser.add_argument("--root", type=Path)
parser.add_argument("--project", choices=["viguard", "lab03"])
args = parser.parse_args()
if args.schema:
    print(json.dumps(ResearchArtifact.model_json_schema(), ensure_ascii=True, indent=2))
elif args.root is None or args.project is None:
    parser.error("Validation requires --root and --project.")
else:
    try:
        report = load_report(args.root, args.project)
    except ServiceError:
        raise SystemExit("FAIL: invalid artifact; no content exposed.") from None
    if report.status != "available":
        raise SystemExit("FAIL: research.json missing.")
    print("PASS: schema, references and aggregate consistency. Publication review remains manual.")
