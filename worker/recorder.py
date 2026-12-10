"""Collects real execution steps: measured latency, ok/failed/skipped, short summaries."""
import threading
import time
from contextlib import contextmanager
from typing import List, Optional

from .schema import EvidenceItem, ExecutionStep

MAX_SUMMARY = 300


def short(text, limit: int = MAX_SUMMARY) -> str:
    s = " ".join(str(text).split())
    return s if len(s) <= limit else s[: limit - 1] + "…"


class PublicError(Exception):
    """Exception whose message is a fixed, safe string that may be shown to the client."""


class DeadlineExceeded(PublicError):
    pass


class Cancelled(DeadlineExceeded):
    """The job was cancelled by its client; remaining steps are skipped like after a deadline."""


class StepHandle:
    def __init__(self, name: str, source: str, kind: Optional[str]):
        self.name, self.source, self.kind = name, source, kind
        self.status = "ok"
        self.summary = ""
        self.evidence_text: Optional[str] = None   # defaults to the step summary
        self.url: Optional[str] = None
        self.url_index: Optional[int] = None
        self.data: Optional[dict] = None
        self.t0 = time.perf_counter()
        self.child_s = 0.0

    def ok(self, summary: str):
        self.status, self.summary = "ok", short(summary)

    def fail(self, reason: str):
        self.status, self.summary = "failed", short(reason)

    def skip(self, reason: str):
        self.status, self.summary = "skipped", short(reason)


class Recorder:
    def __init__(self, deadline_s: Optional[float] = None, cancel_event: Optional[threading.Event] = None):
        self._steps: List[ExecutionStep] = []
        self._evidence: List[EvidenceItem] = []
        self._stack: List[StepHandle] = []
        self._slots: List[Optional[ExecutionStep]] = []
        self._lock = threading.Lock()
        self.t0 = time.perf_counter()
        self.deadline = self.t0 + deadline_s if deadline_s else None
        self.cancel_event = cancel_event

    @property
    def deadline_hit(self) -> bool:
        return bool(self.deadline and time.perf_counter() > self.deadline)

    @property
    def current_step(self) -> Optional[str]:
        """Name of the innermost step that is running now (read by the job API while polling)."""
        stack = list(self._stack)
        return stack[-1].name if stack else None

    def check_deadline(self):
        if self.cancel_event is not None and self.cancel_event.is_set():
            raise Cancelled("analysis cancelled")
        if self.deadline and time.perf_counter() > self.deadline:
            raise DeadlineExceeded("analysis deadline exceeded")

    @contextmanager
    def step(self, name: str, source: str, kind: Optional[str] = None):
        """Records one step. Latency excludes nested steps (e.g. Jina fetch vs. its LLM summary).
        If the body raises, the step is marked failed and the exception propagates."""
        with self._lock:
            slot = len(self._slots)
            self._slots.append(None)
        h = StepHandle(name, source, kind)
        self._stack.append(h)
        try:
            self.check_deadline()
            yield h
        except DeadlineExceeded as e:
            h.skip(str(e))
            raise
        except Exception as e:
            # Only fixed, safe reason strings are exposed (never raw exception text: it may hold URLs/keys).
            h.fail(str(e) if isinstance(e, PublicError) else type(e).__name__)
            raise
        finally:
            self._stack.pop()
            total = time.perf_counter() - h.t0
            if self._stack:
                self._stack[-1].child_s += total
            own_ms = max(0, int((total - h.child_s) * 1000))
            ids = []
            with self._lock:
                if h.kind:
                    ev = EvidenceItem(id=f"ev{len(self._evidence) + 1}", kind=h.kind, source=h.source,
                                      status=h.status, summary=short(h.evidence_text or h.summary or h.status),
                                      url=h.url, data=h.data if h.status == "ok" else None)
                    self._evidence.append(ev)
                    ids.append(ev.id)
                self._slots[slot] = ExecutionStep(
                    name=h.name, source=h.source, status=h.status,
                    summary=h.summary or ("done" if h.status == "ok" else h.status),
                    latency_ms=own_ms, evidence_ids=ids, url_index=h.url_index)

    @property
    def steps(self) -> List[ExecutionStep]:
        with self._lock:
            return [s for s in self._slots if s is not None]

    @property
    def evidence(self) -> List[EvidenceItem]:
        with self._lock:
            return list(self._evidence)

    def total_ms(self) -> int:
        return int((time.perf_counter() - self.t0) * 1000)
