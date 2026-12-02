"""MVC View layer: resolves and serves HTML, CSS, JavaScript, and guide views."""
from __future__ import annotations

from pathlib import Path

from fastapi import HTTPException
from fastapi.responses import FileResponse, Response

from .. import settings

ROOT = settings.ROOT_DIR


def render_file_view(relative_path: str | Path, *, media_type: str | None = None,
                     filename: str | None = None, not_found_detail: str = "View not found.") -> FileResponse:
    path = ROOT / relative_path
    if not path.is_file():
        raise HTTPException(404, not_found_detail)
    kwargs: dict = {}
    if media_type:
        kwargs["media_type"] = media_type
    if filename:
        kwargs["filename"] = filename
    return FileResponse(path, **kwargs)


def empty_icon_response() -> Response:
    return Response(status_code=204)
