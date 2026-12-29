"""MVC Controller: Field observation photo upload & retrieval."""
from __future__ import annotations

import hashlib
import hmac
import io

from fastapi import APIRouter, Depends, File, Header, HTTPException, UploadFile
from fastapi.responses import FileResponse
from PIL import Image, ImageOps
from sqlalchemy import select

from .. import database, rbac, settings

router = APIRouter(prefix="/api/v1/observations", tags=["observations-media"])

UPLOAD_DIR = settings.DATA_DIR / "uploads" / "observations"
MAX_PHOTO_BYTES = 8 * 1024 * 1024  # 8 MB
MAX_PIXELS = 60_000_000  # a small file can unpack into a picture that fills the memory
MAX_SIDE = 2400


def clean_photo(data: bytes) -> bytes:
    """A new JPEG with only the picture in it. Phones hide the exact place, time and phone model inside a photo."""
    try:
        with Image.open(io.BytesIO(data), formats=("JPEG", "PNG", "WEBP")) as photo:
            if photo.width * photo.height > MAX_PIXELS:
                raise HTTPException(413, "The photo has too many pixels.")
            picture = ImageOps.exif_transpose(photo).convert("RGB")
        picture.thumbnail((MAX_SIDE, MAX_SIDE))
        plain = Image.new("RGB", picture.size)
        plain.paste(picture)
        out = io.BytesIO()
        plain.save(out, "JPEG", quality=88)
        return out.getvalue()
    except HTTPException:
        raise
    except Exception as exc:  # broken files raise many kinds of error
        raise HTTPException(400, "Unsupported photo format. Upload a JPEG, PNG, or WebP image.") from exc


@router.post("/{observation_id}/photo")
def upload_observation_photo(observation_id: str, file: UploadFile = File(...), x_photo_key: str = Header(default="")):
    """Only the person who sent the report has its key, and a photo that is already there cannot be replaced."""
    with database.engine.connect() as conn:
        row = conn.execute(select(database.observations.c.photo_key_hash, database.observations.c.photo_path)
                           .where(database.observations.c.id == observation_id)).first()
    if row is None:
        raise HTTPException(404, "Observation not found.")
    if not row.photo_key_hash or not hmac.compare_digest(row.photo_key_hash, hashlib.sha256(x_photo_key.encode()).hexdigest()):
        raise HTTPException(403, "Only the sender of a report can add its photo.")
    if row.photo_path:
        raise HTTPException(409, "This report already has a photo.")
    data = file.file.read(MAX_PHOTO_BYTES + 1)
    if not data:
        raise HTTPException(400, "Uploaded file is empty.")
    if len(data) > MAX_PHOTO_BYTES:
        raise HTTPException(413, "Photo exceeds the 8 MB upload limit.")
    data = clean_photo(data)

    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    (UPLOAD_DIR / f"{observation_id}.jpg").write_bytes(data)  # the id is one of ours: it was found in the database
    rel_path = f"uploads/observations/{observation_id}.jpg"
    with database.engine.begin() as conn:
        conn.execute(database.observations.update().where(database.observations.c.id == observation_id).values(photo_path=rel_path))
    return {"observation_id": observation_id, "photo_url": f"/api/v1/observations/{observation_id}/photo", "size_bytes": len(data)}


@router.get("/{observation_id}/photo")
def get_observation_photo(observation_id: str, actor: dict = Depends(rbac.resolve_actor)):
    with database.engine.connect() as conn:
        row = conn.execute(select(database.observations.c.photo_path, database.observations.c.status)
                           .where(database.observations.c.id == observation_id)).first()
    if row is None or not row.photo_path or (row.status != "field_verified" and not rbac.is_official(actor)):
        raise HTTPException(404, "No photo attached to this observation.")
    target = (settings.DATA_DIR / str(row.photo_path)).resolve()
    if not target.is_file():
        raise HTTPException(404, "Attached photo file is missing from local storage.")
    return FileResponse(target)
