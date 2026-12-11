from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse
from starlette.staticfiles import StaticFiles

# Explicit document routes keep API errors and missing files out of the SPA fallback.
DOCUMENT_ROUTES = (
    "/",
    "/scanner",
    "/check",
    "/investigation",
    "/research",
    "/research/viguard",
    "/research/lab03",
)


def mount_frontend(app: FastAPI, directory: Path) -> None:
    root = directory.resolve(strict=True)
    index = root / "index.html"
    if not index.is_file() or index.is_symlink():
        raise ValueError("Frontend build is missing index.html.")
    for folder in ("assets", "licenses"):
        target = root / folder
        if target.is_symlink() or not target.is_dir():
            raise ValueError("Frontend build is missing a static directory.")
        app.mount(f"/{folder}", StaticFiles(directory=target), name=folder)

    async def document():
        return FileResponse(index, media_type="text/html")

    for route in DOCUMENT_ROUTES:
        app.add_api_route(route, document, methods=["GET", "HEAD"], include_in_schema=False)
