"""SmishX live worker: runs the unmodified paper pipeline (main.SMSPhishingDetector)
for one SMS and reports real execution steps and evidence."""
import os
import sys

# main.py / config.py live in the repository root (not a package).
_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if _ROOT not in sys.path:
    sys.path.insert(0, _ROOT)
