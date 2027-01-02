"""Move the app's data from its SQLite file to PostgreSQL, and prove that every row arrived.

  python scripts/copy_database.py --check                      only look for rows PostgreSQL would refuse; changes nothing
  python scripts/copy_database.py --to postgresql+psycopg://user:password@host:5432/canalwatchai

Stop the app first. The source is only read. The target must be empty (a fresh database, or one where the app has only
started once); a database with accounts, checks or reports in it is refused. Tip: put the address in the environment variable
TARGET_DATABASE_URL instead of --to, so the password does not stay in the command history.
"""
from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from sqlalchemy import String, create_engine, func, inspect, select  # noqa: E402

from canalwatchai import database, settings  # noqa: E402

TABLES = database.metadata.sorted_tables  # parents before children
BATCH = 500


def source_engine(url: str):
    engine = create_engine(url)
    if engine.dialect.name == "sqlite" and not Path(engine.url.database or "").is_file():
        sys.exit(f"Database not found: {engine.url.database}")
    return engine


def problems(source) -> list[str]:
    """SQLite accepts too-long text and rows whose parent is gone; PostgreSQL does not."""
    out = []
    have = set(inspect(source).get_table_names())
    with source.connect() as conn:
        for t in TABLES:
            if t.name not in have:
                continue
            for c in t.columns:
                if isinstance(c.type, String) and c.type.length:
                    n = conn.execute(select(func.count()).select_from(t).where(func.length(c) > c.type.length)).scalar_one()
                    if n:
                        out.append(f"{t.name}.{c.name}: {n} rows are longer than {c.type.length} letters")
                if not c.nullable:
                    n = conn.execute(select(func.count()).select_from(t).where(c.is_(None))).scalar_one()
                    if n:
                        out.append(f"{t.name}.{c.name}: {n} rows are empty but may not be")
                for fk in c.foreign_keys:
                    p = fk.column
                    n = conn.execute(select(func.count()).select_from(t).where(c.is_not(None), c.not_in(select(p)))).scalar_one()
                    if n:
                        out.append(f"{t.name}.{c.name}: {n} rows point to a missing row in {p.table.name}")
    return out


def count(conn, table) -> int:
    return conn.execute(select(func.count()).select_from(table)).scalar_one()


def copy(source, target) -> dict[str, int]:
    have = set(inspect(source).get_table_names())
    database.engine = target  # the app's own start-up makes the tables, indexes and map columns
    database.init_db()
    done: dict[str, int] = {}
    with source.connect() as src, target.begin() as dst:  # one transaction: all rows or none
        used = [t.name for t in TABLES if t is not database.regions and count(dst, t)]
        if used:
            sys.exit(f"The target already holds data ({', '.join(used)}). Use an empty database. Nothing was copied.")
        dst.execute(database.regions.delete())  # the built-in places the start-up put there; the copy has them too
        for t in TABLES:
            if t.name not in have:
                continue
            columns = [c for c in t.columns if c.name in {x["name"] for x in inspect(source).get_columns(t.name)}]
            rows = src.execution_options(stream_results=True).execute(select(*columns))
            while chunk := rows.fetchmany(BATCH):
                dst.execute(t.insert(), [dict(r._mapping) for r in chunk])
            done[t.name] = count(dst, t)
            if done[t.name] != count(src, t):
                raise RuntimeError(f"{t.name}: the number of rows differs. Nothing was copied.")
        if target.dialect.name == "postgresql":
            for name in ("regions", "legal_baselines", "observations"):
                dst.exec_driver_sql(f"UPDATE {name} SET geom = ST_SetSRID(ST_GeomFromGeoJSON(geometry_json::text), 4326) "
                                    "WHERE geom IS NULL AND geometry_json IS NOT NULL AND geometry_json::text <> 'null'")
    return done


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--from", dest="source", default=f"sqlite:///{(settings.DATA_DIR / 'canalwatch.db').as_posix()}")
    ap.add_argument("--to", default=os.getenv("TARGET_DATABASE_URL", ""))
    ap.add_argument("--check", action="store_true")
    args = ap.parse_args()
    source = source_engine(args.source)
    found = problems(source)
    for p in found:
        print("PROBLEM", p)
    if args.check or found:
        print("Nothing was copied." if found else "No problems found. Nothing was copied (--check).")
        return 1 if found else 0
    if not args.to:
        ap.error("say where to copy to: --to or TARGET_DATABASE_URL")
    target = create_engine(args.to)
    if target.url == source.url:
        ap.error("the source and the target are the same database")
    for name, n in copy(source, target).items():
        print(f"{n:>8}  {name}")
    print("Done: every table has the same number of rows in both databases.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
