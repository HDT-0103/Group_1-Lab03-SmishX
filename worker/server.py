"""FastAPI worker. POST /analyze {text} -> AnalysisResult; GET /health.

Run:  python -m worker.server [--record] [--host 0.0.0.0 --port 8099]
Security: bearer token (WORKER_TOKEN, required), 1 concurrent analysis, rate limit,
no logging or storage of SMS text (only --record, after explicit approval, stores a run).
"""
import argparse
import asyncio
import hmac
import json
import logging
import os
import threading
import time
from collections import OrderedDict, deque
from typing import Callable, Deque, Dict, Optional

from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.responses import JSONResponse

from . import netguard
from .runner import run_analysis
from .schema import AnalysisResult, AnalyzeRequest, ApproveRequest
from .settings import Settings, load_settings

log = logging.getLogger("smishx.worker")
PENDING_TTL_S = 900
MAX_PENDING = 5
RECORD_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "recorded_runs")


class RateLimiter:
    def __init__(self, per_min: int, clock: Callable[[], float] = time.monotonic):
        self.per_min, self.clock, self.hits = per_min, clock, deque()  # type: int, Callable, Deque[float]

    def allow(self) -> bool:
        now = self.clock()
        while self.hits and now - self.hits[0] > 60:
            self.hits.popleft()
        if len(self.hits) >= self.per_min:
            return False
        self.hits.append(now)
        return True


def create_app(cfg: Optional[Settings] = None, analyze_fn=run_analysis, record_dir: str = RECORD_DIR) -> FastAPI:
    cfg = cfg or load_settings()
    if not cfg.worker_token:
        raise RuntimeError("WORKER_TOKEN must be set (the worker refuses to run unauthenticated).")
    netguard.install_connect_guard()
    app = FastAPI(title="SmishX live worker", docs_url=None, redoc_url=None, openapi_url=None)
    busy = threading.Lock()
    limiter = RateLimiter(cfg.rate_limit_per_min)
    pending: "OrderedDict[str, dict]" = OrderedDict()  # only filled when record mode is on

    def authed(authorization: Optional[str] = Header(default=None)) -> None:
        token = (authorization or "")[7:] if (authorization or "").lower().startswith("bearer ") else ""
        if not hmac.compare_digest(token.encode(), cfg.worker_token.encode()):
            raise HTTPException(status_code=401, detail="unauthorized")

    @app.middleware("http")
    async def limit_body(request: Request, call_next):
        if int(request.headers.get("content-length") or 0) > 8192:
            return JSONResponse({"detail": "request too large"}, status_code=413)
        return await call_next(request)

    @app.get("/health")
    def health(authorization: Optional[str] = Header(default=None)):
        out = {"status": "ok", "record_mode": cfg.record_mode}
        try:
            authed(authorization)
        except HTTPException:
            return out  # unauthenticated callers only learn that the worker is up
        out.update({"model": cfg.llm_model, "endpoint_host": cfg.endpoint_host, "code_commit": cfg.code_commit,
                    "has_jina_key": bool(cfg.jina_api_key), "has_google_key": cfg.has_google,
                    "busy": busy.locked()})
        return out

    @app.post("/analyze", dependencies=[Depends(authed)])
    async def analyze(req: AnalyzeRequest):
        if len(req.text) > cfg.max_sms_chars:
            raise HTTPException(status_code=413, detail="SMS too long")
        if not limiter.allow():
            raise HTTPException(status_code=429, detail="rate limit exceeded", headers={"Retry-After": "10"})
        if not busy.acquire(blocking=False):
            raise HTTPException(status_code=429, detail="worker busy: one analysis at a time",
                                headers={"Retry-After": "5"})

        def job():
            try:
                return analyze_fn(req.text, cfg)
            finally:
                busy.release()  # released only when the work really ends, even after a client timeout

        try:
            result, shots = await asyncio.wait_for(asyncio.to_thread(job), cfg.analysis_deadline_s + 30)
        except asyncio.TimeoutError:
            raise HTTPException(status_code=504, detail="analysis timed out")
        except Exception as e:  # noqa: BLE001
            log.error("analysis crashed: %s", type(e).__name__)  # never log the SMS or exception text
            raise HTTPException(status_code=500, detail="internal error")
        if cfg.record_mode:
            pending[result.metadata.run_id] = {"sms": req.text, "result": result, "shots": shots, "t": time.time()}
            while len(pending) > MAX_PENDING:
                pending.popitem(last=False)
        body = result.model_dump()
        return JSONResponse(body, status_code=502 if result.status == "failed" else 200)

    if cfg.record_mode:
        @app.post("/runs/{run_id}/approve", dependencies=[Depends(authed)])
        def approve(run_id: str, req: ApproveRequest):
            """Persist a run the user has reviewed. Screenshots are saved only with approve_screenshots=true."""
            now = time.time()
            for k in [k for k, v in pending.items() if now - v["t"] > PENDING_TTL_S]:
                pending.pop(k)
            item = pending.pop(run_id, None)
            if item is None:
                raise HTTPException(status_code=404, detail="no pending run with that id (expired or unknown)")
            os.makedirs(record_dir, exist_ok=True)
            result: AnalysisResult = item["result"]
            saved = []
            if req.approve_screenshots:
                for name, data in item["shots"].items():
                    fname = f"{run_id}_{name}"
                    with open(os.path.join(record_dir, fname), "wb") as f:
                        f.write(data)
                    saved.append(fname)
            doc = {"sms": item["sms"], "approved_by_user": True, "screenshots": saved,
                   "result": result.model_dump()}
            path = os.path.join(record_dir, f"{run_id}.json")
            with open(path, "w", encoding="utf-8") as f:
                json.dump(doc, f, ensure_ascii=False, indent=2)
            return {"saved": os.path.basename(path), "screenshots": saved}

    return app


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8099)
    ap.add_argument("--record", action="store_true",
                    help="enable POST /runs/{id}/approve to save reviewed runs into recorded_runs/")
    args = ap.parse_args()
    if args.record:
        os.environ["WORKER_RECORD"] = "1"
    import uvicorn
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(message)s")
    uvicorn.run(create_app(), host=args.host, port=args.port, log_level="warning", access_log=False)


if __name__ == "__main__":
    main()
