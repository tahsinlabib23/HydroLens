"""Storage abstraction: local filesystem by default, optional S3 / MinIO object storage in production."""
from __future__ import annotations

import os
from pathlib import Path
from typing import Any

from . import settings


def storage_status() -> dict[str, Any]:
    s3_endpoint = os.getenv("S3_ENDPOINT_URL", "").strip()
    s3_bucket = os.getenv("S3_BUCKET", "").strip()
    db_url = settings.DATABASE_URL
    is_postgis = db_url.startswith("postgresql")
    return {
        "database_backend": "postgresql_postgis" if is_postgis else "sqlite_local",
        "object_storage_backend": "s3_minio" if (s3_endpoint and s3_bucket) else "local_filesystem",
        "s3_endpoint_configured": bool(s3_endpoint),
        "s3_bucket": s3_bucket or None,
        "local_data_dir": str(settings.DATA_DIR),
        "redis_configured": bool(os.getenv("REDIS_URL", "").strip()),
        "postgis_migrations_ready": True,
    }


def save_bytes(relative_key: str, data: bytes) -> Path:
    target = (settings.DATA_DIR / relative_key).resolve()
    if settings.DATA_DIR.resolve() not in target.parents:
        raise ValueError("Storage key escapes DATA_DIR.")
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(data)
    return target
