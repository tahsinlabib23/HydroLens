"""MVC Controller: Field observation photo upload & retrieval."""
from __future__ import annotations

from pathlib import Path

from fastapi import APIRouter, File, HTTPException, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import select

from .. import database, settings

router = APIRouter(prefix="/api/v1/observations", tags=["observations-media"])

UPLOAD_DIR = settings.DATA_DIR / "uploads" / "observations"
ALLOWED_CONTENT_TYPES = {
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
}
MAX_PHOTO_BYTES = 8 * 1024 * 1024  # 8 MB


@router.post("/{observation_id}/photo")
async def upload_observation_photo(observation_id: str, file: UploadFile = File(...)):
    with database.engine.connect() as conn:
        row = conn.execute(
            select(database.observations.c.id).where(database.observations.c.id == observation_id)
        ).first()
    if row is None:
        raise HTTPException(404, "Observation not found.")

    ctype = (file.content_type or "").lower().split(";")[0].strip()
    ext = ALLOWED_CONTENT_TYPES.get(ctype)
    if not ext:
        suffix = Path(file.filename or "").suffix.lower()
        if suffix in (".jpg", ".jpeg"):
            ext = ".jpg"
        elif suffix == ".png":
            ext = ".png"
        elif suffix == ".webp":
            ext = ".webp"
        else:
            raise HTTPException(400, "Unsupported photo format. Upload a JPEG, PNG, or WebP image.")

    data = await file.read()
    if not data:
        raise HTTPException(400, "Uploaded file is empty.")
    if len(data) > MAX_PHOTO_BYTES:
        raise HTTPException(413, "Photo exceeds the 8 MB upload limit.")

    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    safe_name = f"{observation_id}{ext}"
    target = (UPLOAD_DIR / safe_name).resolve()
    if UPLOAD_DIR.resolve() not in target.parents:
        raise HTTPException(400, "Invalid observation ID.")
    target.write_bytes(data)

    rel_path = f"uploads/observations/{safe_name}"
    with database.engine.begin() as conn:
        conn.execute(
            database.observations.update()
            .where(database.observations.c.id == observation_id)
            .values(photo_path=rel_path)
        )

    return {
        "observation_id": observation_id,
        "photo_path": rel_path,
        "photo_url": f"/api/v1/observations/{observation_id}/photo",
        "size_bytes": len(data),
    }


@router.get("/{observation_id}/photo")
def get_observation_photo(observation_id: str):
    with database.engine.connect() as conn:
        row = conn.execute(
            select(database.observations.c.photo_path).where(database.observations.c.id == observation_id)
        ).first()
    if row is None or not row[0]:
        raise HTTPException(404, "No photo attached to this observation.")
    target = (settings.DATA_DIR / str(row[0])).resolve()
    if not target.is_file():
        raise HTTPException(404, "Attached photo file is missing from local storage.")
    return FileResponse(target)
