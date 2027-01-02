"""Back up the app's database, and the files people made (report photos, hand labels), to .data/backups/auto/ and keep
the newest few.

SQLite: a consistent copy (safe while the app runs), checked, then compressed. PostgreSQL: pg_dump, which must be
installed. Only files this script made are ever deleted; hand-made backups in .data/backups/ are left alone.
scripts/yearly_refresh.py runs it weekly. The copy is on the same disk: use --to for a USB drive or another disk.

  python scripts/backup_db.py [--keep 4] [--to E:\\hydrolens-backups]

Restore (SQLite): stop the app, unzip the .gz, and put it in place of .data/canalwatch.db; delete canalwatch.db-wal
and canalwatch.db-shm beside it, which belong to the old file.
Restore the files: unzip canalwatch-files-*.zip into .data/
Restore (PostgreSQL): unzip, then pg_restore --clean --dbname <database> <file>
"""
from __future__ import annotations

import argparse
import gzip
import hashlib
import os
import shutil
import sqlite3
import subprocess
import sys
import zipfile
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from sqlalchemy.engine import make_url  # noqa: E402

from canalwatchai import ops_health, settings  # noqa: E402

KEEP = 4
# No script can make these again. The labels are in all of these files (canalwatchai/ground_truth.py reads them).
FILES = (("uploads", "**/*"), ("research/canal_labels", "**/*.csv"), ("research/canal_labels", "*.txt"),
         ("research/canal_labels", "*.json"), ("research/canal_strict", "*.csv"))
FILES_NAME = "canalwatch-files-*.zip"


def copy_sqlite(source: Path, target: Path) -> None:
    if not source.is_file():
        raise RuntimeError(f"Database not found: {source}")
    if shutil.disk_usage(target.parent).free < 2 * source.stat().st_size + 500_000_000:
        raise RuntimeError("Not enough free disk space for a backup")
    with closing(sqlite3.connect(f"{source.as_uri()}?mode=ro", uri=True, timeout=60)) as src, closing(sqlite3.connect(target)) as dst:
        src.backup(dst)
        result = dst.execute("PRAGMA quick_check").fetchone()[0]
    if result != "ok":
        raise RuntimeError(f"The copy failed its check: {result}")


def dump_postgres(url, target: Path) -> None:
    if not shutil.which("pg_dump"):
        raise RuntimeError("pg_dump is not installed; it is needed to back up PostgreSQL")
    cmd = ["pg_dump", "--format=custom", "--file", str(target), "--dbname", url.database]
    for flag, value in (("--host", url.host), ("--port", url.port), ("--username", url.username)):
        cmd += [flag, str(value)] if value else []
    env = {**os.environ, **({"PGPASSWORD": url.password} if url.password else {})}  # never on the command line
    done = subprocess.run(cmd, env=env, capture_output=True, text=True, timeout=3600)
    if done.returncode:
        raise RuntimeError(f"pg_dump failed: {done.stderr.strip()[-300:]}")


def compress(source: Path, target: Path) -> None:
    """Compress, then read it back to be sure it can be restored."""
    with source.open("rb") as src, gzip.open(target, "wb", compresslevel=5) as dst:
        shutil.copyfileobj(src, dst, 1 << 20)
    with source.open("rb") as a, gzip.open(target, "rb") as b:
        if hashlib.file_digest(a, "sha256").digest() != hashlib.file_digest(b, "sha256").digest():
            raise RuntimeError("The compressed backup does not match the database copy")


def backup(folder: Path, keep: int = KEEP) -> Path:
    folder.mkdir(parents=True, exist_ok=True)
    url = make_url(settings.DATABASE_URL)
    sqlite = url.get_backend_name() == "sqlite"
    name = f"canalwatch-{datetime.now(timezone.utc):%Y%m%dT%H%M%SZ}.{'db' if sqlite else 'dump'}.gz"
    raw, part = folder / (name + ".raw"), folder / (name + ".part")
    try:
        if sqlite:
            copy_sqlite(Path(url.database).resolve(), raw)
        else:
            dump_postgres(url, raw)
        compress(raw, part)
        part.replace(folder / name)
    finally:
        raw.unlink(missing_ok=True)
        part.unlink(missing_ok=True)
    for old in sorted(folder.glob(ops_health.BACKUP_NAME), key=lambda p: p.name)[:-keep]:
        old.unlink()
    return folder / name


def backup_files(folder: Path, keep: int = KEEP) -> Path | None:
    """Report photos and hand labels, as they are in the data folder. None: there are none yet."""
    found = [p for sub, pattern in FILES for p in sorted((settings.DATA_DIR / sub).glob(pattern)) if p.is_file()]
    if not found:
        return None
    if shutil.disk_usage(folder).free < sum(p.stat().st_size for p in found) + 500_000_000:
        raise RuntimeError("Not enough free disk space for the photos and labels")
    target = folder / f"canalwatch-files-{datetime.now(timezone.utc):%Y%m%dT%H%M%SZ}.zip"
    part = target.with_suffix(".part")
    try:
        with zipfile.ZipFile(part, "w", zipfile.ZIP_DEFLATED) as z:
            for p in found:
                z.write(p, p.relative_to(settings.DATA_DIR).as_posix())
        with zipfile.ZipFile(part) as z:
            if z.testzip():
                raise RuntimeError("The copy of the photos and labels failed its check")
        part.replace(target)
    finally:
        part.unlink(missing_ok=True)
    for old in sorted(folder.glob(FILES_NAME), key=lambda p: p.name)[:-keep]:
        old.unlink()
    return target


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--keep", type=int, default=KEEP, help="how many backups to keep (default 4)")
    ap.add_argument("--to", type=Path, default=ops_health.backup_dir(), help="another folder, e.g. on a USB drive")
    args = ap.parse_args()
    if args.keep < 1:
        ap.error("--keep must be at least 1")
    try:
        made = backup(args.to, args.keep)
        files = backup_files(args.to, args.keep)
    except (RuntimeError, OSError, sqlite3.Error, subprocess.TimeoutExpired) as exc:
        raise SystemExit(f"Backup failed: {exc}") from None
    print(f"wrote {made} ({made.stat().st_size / 1e6:.1f} MB)")
    if files:
        print(f"wrote {files} ({files.stat().st_size / 1e6:.1f} MB)")


if __name__ == "__main__":
    main()
