import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

import pytest

import worker.jobs as _jobs

REAL_PROBE_OLLAMA = _jobs.probe_ollama      # kept for the test of the probe itself


@pytest.fixture(autouse=True)
def _ollama_up(monkeypatch):
    """Offline tests: pretend the local model server is up and has every model.
    Tests of the probe itself pass their own local_probe or undo this patch."""
    import worker.jobs as jobs

    class _All(set):
        def __contains__(self, item):
            return True
    monkeypatch.setattr(jobs, "probe_ollama", lambda base_url: _All())
