from __future__ import annotations

from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

from sqlalchemy import JSON, Boolean, Column, Float, ForeignKey, Index, Integer, MetaData, String, Table, Text, create_engine, event, select, text
from sqlalchemy.engine import Engine
from sqlalchemy.pool import StaticPool

from . import settings


metadata = MetaData()

regions = Table(
    "regions", metadata,
    Column("id", String(64), primary_key=True),
    Column("label", String(200), nullable=False),
    Column("module", String(24), nullable=False),
    Column("district", String(120), nullable=False),
    Column("upazila", String(120), nullable=False),
    Column("center", JSON, nullable=False),
    Column("bbox", JSON, nullable=False),
    Column("geometry_json", JSON, nullable=False),
    Column("aoi_source", String(64), nullable=False),
    Column("created_at", String(40), nullable=False),
)

baselines = Table(
    "legal_baselines", metadata,
    Column("id", String(36), primary_key=True),
    Column("region_id", String(64), ForeignKey("regions.id"), nullable=False),
    Column("label", String(200), nullable=False),
    Column("source_name", String(240), nullable=False),
    Column("source_survey", String(24), nullable=False),
    Column("geometry_json", JSON, nullable=False),
    Column("source_date", String(32), nullable=True),
    Column("is_authoritative", Boolean, nullable=False, default=False),
    Column("uploaded_at", String(40), nullable=False),
)

microzones = Table(
    "microzones", metadata,
    Column("id", String(36), primary_key=True),
    Column("region_id", String(64), ForeignKey("regions.id"), nullable=False),
    Column("zone_code", String(80), nullable=False),
    Column("label", String(200), nullable=False),
    Column("landmark", String(240), nullable=True),
    Column("geometry_json", JSON, nullable=False),
    Column("source_name", String(240), nullable=False),
    Column("source_url", String(500), nullable=True),
    Column("source_license", String(160), nullable=True),
    Column("source_date", String(32), nullable=True),
    Column("created_at", String(40), nullable=False),
)

scenes = Table(
    "scenes", metadata,
    Column("id", String(160), primary_key=True),
    Column("collection", String(64), primary_key=True),
    Column("region_id", String(64), ForeignKey("regions.id"), primary_key=True, nullable=False),
    Column("datetime", String(40), nullable=False),
    Column("platform", String(64), nullable=True),
    Column("cloud_cover", Float, nullable=True),
    Column("item_json", JSON, nullable=False),
    Column("fetched_at", String(40), nullable=False),
)

analyses = Table(
    "analyses", metadata,
    Column("id", String(36), primary_key=True),
    Column("region_id", String(64), ForeignKey("regions.id"), nullable=False),
    Column("module", String(24), nullable=False),
    Column("mode", String(40), nullable=False),
    Column("before_collection", String(64), nullable=False),
    Column("before_item", String(160), nullable=False),
    Column("after_collection", String(64), nullable=False),
    Column("after_item", String(160), nullable=False),
    Column("result_json", JSON, nullable=False),
    Column("geojson", JSON, nullable=True),
    Column("before_raster", String(300), nullable=True),
    Column("after_raster", String(300), nullable=True),
    Column("created_at", String(40), nullable=False),
)

# Everything about a check except its map shapes: those are about 1 MB each, so read them only for a check being drawn.
ANALYSIS_FACTS = [c for c in analyses.c if c.name != "geojson"]

jobs = Table(
    "jobs", metadata,
    Column("id", String(36), primary_key=True),
    Column("kind", String(40), nullable=False),
    Column("region_id", String(64), nullable=False),
    Column("state", String(20), nullable=False),
    Column("progress", Integer, nullable=False, default=0),
    Column("message", String(500), nullable=False),
    Column("request_json", JSON, nullable=False),
    Column("result_json", JSON, nullable=True),
    Column("error", Text, nullable=True),
    Column("created_at", String(40), nullable=False),
    Column("updated_at", String(40), nullable=False),
)

observations = Table(
    "observations", metadata,
    Column("id", String(36), primary_key=True),
    Column("region_id", String(64), ForeignKey("regions.id"), nullable=False),
    Column("reporter", String(120), nullable=False),
    Column("category", String(80), nullable=False),
    Column("note", String(1000), nullable=False),
    Column("observed_at", String(40), nullable=True),
    Column("accuracy_m", Float, nullable=True),
    Column("geometry_json", JSON, nullable=True),
    Column("microzone_code", String(80), nullable=True),
    Column("microzone_label", String(200), nullable=True),
    Column("microzone_source", String(240), nullable=True),
    Column("status", String(24), nullable=False, default="pending_review"),
    Column("source", String(40), nullable=False, default="web_form"),
    Column("validation_role", String(16), nullable=True),
    Column("photo_path", String(300), nullable=True),
    Column("photo_key_hash", String(64), nullable=True),  # only the sender can add the photo
    Column("created_at", String(40), nullable=False),
)

encroachment_cases = Table(
    "encroachment_cases", metadata,
    Column("id", String(36), primary_key=True),
    Column("region_id", String(64), ForeignKey("regions.id"), nullable=False),
    Column("analysis_id", String(36), nullable=True),
    Column("title", String(240), nullable=False),
    Column("category", String(64), nullable=False, default="suspected_fill"),
    Column("area_ha", Float, nullable=True),
    Column("status", String(32), nullable=False, default="open"),  # steps: canalwatchai/cases.py
    Column("assigned_agency", String(80), nullable=False, default="BWDB"),
    Column("assigned_officer", String(120), nullable=True),
    Column("latitude", Float, nullable=True),
    Column("longitude", Float, nullable=True),
    Column("notes", Text, nullable=True),
    Column("observation_id", String(36), nullable=True, unique=True),  # the citizen report it was opened from
    Column("created_by", String(120), nullable=False, default="System"),
    Column("created_at", String(40), nullable=False),
    Column("updated_at", String(40), nullable=False),
)

# One row per step or note; rows are only ever added, so this is the case's history
case_events = Table(
    "case_events", metadata,
    Column("id", String(36), primary_key=True),
    Column("case_id", String(36), ForeignKey("encroachment_cases.id"), nullable=False),
    Column("actor_name", String(120), nullable=False),
    Column("actor_role", String(40), nullable=False),
    Column("from_status", String(32), nullable=True),
    Column("to_status", String(32), nullable=False),
    Column("agency", String(80), nullable=True),
    Column("officer", String(120), nullable=True),
    Column("note", Text, nullable=True),
    Column("created_at", String(40), nullable=False),
)

# Officials' accounts and logins: canalwatchai/auth.py
users = Table(
    "users", metadata,
    Column("id", String(36), primary_key=True),
    Column("username", String(40), nullable=False, unique=True),
    Column("name", String(120), nullable=False),
    Column("agency", String(80), nullable=True),
    Column("role", String(40), nullable=False),
    Column("password_hash", String(200), nullable=False),
    Column("active", Boolean, nullable=False, default=True),
    Column("must_change_password", Boolean, nullable=False, default=False),
    Column("created_at", String(40), nullable=False),
    Column("updated_at", String(40), nullable=False),
    Column("last_login_at", String(40), nullable=True),
)

sessions = Table(
    "sessions", metadata,
    Column("token_hash", String(64), primary_key=True),
    Column("user_id", String(36), ForeignKey("users.id"), nullable=False),
    Column("created_at", String(40), nullable=False),
    Column("last_seen_at", String(40), nullable=False),
    Column("expires_at", String(40), nullable=False),
)

audit_logs = Table(
    "audit_logs", metadata,
    Column("id", String(36), primary_key=True),
    Column("actor_role", String(40), nullable=False),
    Column("actor_name", String(120), nullable=False),
    Column("actor_username", String(40), nullable=True),
    Column("action", String(80), nullable=False),
    Column("target_type", String(64), nullable=False),
    Column("target_id", String(80), nullable=False),
    Column("detail_json", JSON, nullable=True),
    Column("created_at", String(40), nullable=False),
)

pipeline_runs = Table(
    "pipeline_runs", metadata,
    Column("id", String(36), primary_key=True),
    Column("kind", String(48), nullable=False),
    Column("status", String(32), nullable=False),
    Column("summary_json", JSON, nullable=True),
    Column("created_at", String(40), nullable=False),
)

# What people found at a flagged riverbank or pond: canalwatchai/field_checks.py
field_checks = Table(
    "field_checks", metadata,
    Column("id", String(36), primary_key=True),
    Column("spot_code", String(16), nullable=False),
    Column("kind", String(8), nullable=False),          # bank | pond
    Column("site", String(64), nullable=False),
    Column("union_id", String(24), nullable=True),
    Column("latitude", Float, nullable=False),
    Column("longitude", Float, nullable=False),
    Column("said_json", JSON, nullable=False),          # the warning as it was that day
    Column("outcome", String(24), nullable=False),
    Column("note", String(500), nullable=True),
    Column("checked_on", String(10), nullable=False),
    Column("actor_name", String(120), nullable=False),
    Column("actor_username", String(40), nullable=True),
    Column("created_at", String(40), nullable=False),
)
Index("ix_field_checks_spot", field_checks.c.spot_code)

field_measurements = Table(
    "field_measurements", metadata,
    Column("id", String(36), primary_key=True),
    Column("region_id", String(64), ForeignKey("regions.id"), nullable=False),
    Column("measurement_type", String(48), nullable=False),
    Column("value", Float, nullable=False),
    Column("unit", String(24), nullable=False),
    Column("observed_at", String(40), nullable=False),
    Column("geometry_json", JSON, nullable=False),
    Column("method", String(160), nullable=False),
    Column("source", String(40), nullable=False),
    Column("instrument", String(160), nullable=True),
    Column("sample_id", String(120), nullable=True),
    Column("depth_cm", Float, nullable=True),
    Column("station_id", String(120), nullable=True),
    Column("datum", String(80), nullable=True),
    Column("duration_minutes", Integer, nullable=True),
    Column("note", String(500), nullable=True),
    Column("status", String(24), nullable=False, default="pending_review"),
    Column("created_at", String(40), nullable=False),
)

forecast_log = Table(
    "forecast_log", metadata,
    Column("id", String(36), primary_key=True),
    Column("model", String(24), nullable=False),          # flood | canal_fill | erosion
    Column("region_id", String(64), nullable=False),
    Column("subject", String(64), nullable=False, default=""),  # transect key for erosion, "" otherwise
    Column("issued_on", String(10), nullable=False),      # Bangladesh (UTC+6) date the forecast was served
    Column("issued_at", String(40), nullable=False),
    Column("model_mode", String(80), nullable=False, default=""),
    Column("payload_json", JSON, nullable=False),         # what was predicted (checkable numbers only)
    Column("outcome_json", JSON, nullable=True),          # what happened + scores
    Column("status", String(16), nullable=False, default="pending"),  # pending | partial | scored | unscorable
    Column("scored_at", String(40), nullable=True),
)

Index("ix_observations_region_created", observations.c.region_id, observations.c.created_at)
Index("ix_field_measurements_region_observed", field_measurements.c.region_id, field_measurements.c.observed_at)
Index("ix_field_measurements_status", field_measurements.c.status)
Index("ix_analyses_region_created", analyses.c.region_id, analyses.c.created_at)
Index("ix_case_events_case", case_events.c.case_id, case_events.c.created_at)
Index("ix_jobs_state_updated", jobs.c.state, jobs.c.updated_at)
Index("ix_microzones_region", microzones.c.region_id)
Index("ix_forecast_log_key", forecast_log.c.model, forecast_log.c.region_id, forecast_log.c.subject, forecast_log.c.issued_on, unique=True)
Index("ix_forecast_log_status", forecast_log.c.status)


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def build_engine() -> Engine:
    settings.ensure_data_dirs()
    options: dict[str, Any] = {"pool_pre_ping": True}
    if settings.DATABASE_URL.startswith("sqlite"):
        options["connect_args"] = {"check_same_thread": False, "timeout": 30}
        if settings.DATABASE_URL.endswith(":memory:"):
            options["poolclass"] = StaticPool
    engine = create_engine(settings.DATABASE_URL, **options)
    if engine.dialect.name == "sqlite":
        @event.listens_for(engine, "connect")
        def sqlite_pragmas(dbapi_connection, _connection_record):
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.execute("PRAGMA journal_mode=WAL")
            cursor.execute("PRAGMA busy_timeout=30000")
            cursor.close()
    return engine


engine = build_engine()


def init_db() -> None:
    metadata.create_all(engine)
    if engine.dialect.name == "sqlite":
        with engine.begin() as connection:
            scene_info = connection.exec_driver_sql("PRAGMA table_info(scenes)").fetchall()
            scene_pk = [row[1] for row in sorted((row for row in scene_info if row[5]), key=lambda row: row[5])]
            if scene_info and scene_pk == ["id", "collection"]:
                connection.exec_driver_sql("""
                    CREATE TABLE scenes_multipilot_migration (
                        id VARCHAR(160) NOT NULL,
                        collection VARCHAR(64) NOT NULL,
                        region_id VARCHAR(64) NOT NULL,
                        datetime VARCHAR(40) NOT NULL,
                        platform VARCHAR(64),
                        cloud_cover FLOAT,
                        item_json JSON NOT NULL,
                        fetched_at VARCHAR(40) NOT NULL,
                        PRIMARY KEY (id, collection, region_id),
                        FOREIGN KEY (region_id) REFERENCES regions(id)
                    )
                """)
                connection.exec_driver_sql("""
                    INSERT INTO scenes_multipilot_migration
                        (id, collection, region_id, datetime, platform, cloud_cover, item_json, fetched_at)
                    SELECT id, collection, region_id, datetime, platform, cloud_cover, item_json, fetched_at
                    FROM scenes
                """)
                connection.exec_driver_sql("DROP TABLE scenes")
                connection.exec_driver_sql("ALTER TABLE scenes_multipilot_migration RENAME TO scenes")
            elif scene_info and scene_pk != ["id", "collection", "region_id"]:
                raise RuntimeError(f"Unexpected scenes primary key in SQLite: {scene_pk}")
            existing_columns = {row[1] for row in connection.exec_driver_sql("PRAGMA table_info(observations)")}
            if "observed_at" not in existing_columns:
                connection.exec_driver_sql("ALTER TABLE observations ADD COLUMN observed_at VARCHAR(40)")
            if "accuracy_m" not in existing_columns:
                connection.exec_driver_sql("ALTER TABLE observations ADD COLUMN accuracy_m FLOAT")
            if "validation_role" not in existing_columns:
                connection.exec_driver_sql("ALTER TABLE observations ADD COLUMN validation_role VARCHAR(16)")
            for column_name, column_type in (
                ("microzone_code", "VARCHAR(80)"),
                ("microzone_label", "VARCHAR(200)"),
                ("microzone_source", "VARCHAR(240)"),
                ("photo_path", "VARCHAR(300)"),
                ("photo_key_hash", "VARCHAR(64)"),
            ):
                if column_name not in existing_columns:
                    connection.exec_driver_sql(f"ALTER TABLE observations ADD COLUMN {column_name} {column_type}")
            existing_zone_columns = {row[1] for row in connection.exec_driver_sql("PRAGMA table_info(microzones)")}
            for column_name, column_type in (
                ("source_url", "VARCHAR(500)"),
                ("source_license", "VARCHAR(160)"),
                ("source_date", "VARCHAR(32)"),
            ):
                if column_name not in existing_zone_columns:
                    connection.exec_driver_sql(f"ALTER TABLE microzones ADD COLUMN {column_name} {column_type}")
            case_columns = {row[1] for row in connection.exec_driver_sql("PRAGMA table_info(encroachment_cases)")}
            for column_name, column_type in (("assigned_officer", "VARCHAR(120)"), ("latitude", "FLOAT"), ("longitude", "FLOAT"),
                                             ("observation_id", "VARCHAR(36)")):
                if column_name not in case_columns:
                    connection.exec_driver_sql(f"ALTER TABLE encroachment_cases ADD COLUMN {column_name} {column_type}")
            if "actor_username" not in {row[1] for row in connection.exec_driver_sql("PRAGMA table_info(audit_logs)")}:
                connection.exec_driver_sql("ALTER TABLE audit_logs ADD COLUMN actor_username VARCHAR(40)")
    elif engine.dialect.name == "postgresql":
        with engine.begin() as connection:
            scene_pk = connection.execute(text("""
                SELECT tc.constraint_name, kcu.column_name, kcu.ordinal_position
                FROM information_schema.table_constraints tc
                JOIN information_schema.key_column_usage kcu
                  ON tc.constraint_name = kcu.constraint_name
                 AND tc.table_schema = kcu.table_schema
                WHERE tc.constraint_type = 'PRIMARY KEY'
                  AND tc.table_schema = current_schema()
                  AND tc.table_name = 'scenes'
                ORDER BY kcu.ordinal_position
            """)).all()
            scene_pk_columns = [row.column_name for row in scene_pk]
            if scene_pk_columns == ["id", "collection"]:
                constraint = engine.dialect.identifier_preparer.quote(scene_pk[0].constraint_name)
                connection.exec_driver_sql(f"ALTER TABLE scenes DROP CONSTRAINT {constraint}")
                connection.exec_driver_sql("ALTER TABLE scenes ADD PRIMARY KEY (id, collection, region_id)")
            elif scene_pk_columns and scene_pk_columns != ["id", "collection", "region_id"]:
                raise RuntimeError(f"Unexpected scenes primary key in PostgreSQL: {scene_pk_columns}")
            connection.exec_driver_sql("CREATE EXTENSION IF NOT EXISTS postgis")
            connection.exec_driver_sql("ALTER TABLE regions ADD COLUMN IF NOT EXISTS geom geometry(Polygon, 4326)")
            connection.exec_driver_sql("ALTER TABLE legal_baselines ADD COLUMN IF NOT EXISTS geom geometry(Geometry, 4326)")
            connection.exec_driver_sql("ALTER TABLE observations ADD COLUMN IF NOT EXISTS geom geometry(Point, 4326)")
            connection.exec_driver_sql("ALTER TABLE observations ADD COLUMN IF NOT EXISTS observed_at VARCHAR(40)")
            connection.exec_driver_sql("ALTER TABLE observations ADD COLUMN IF NOT EXISTS accuracy_m DOUBLE PRECISION")
            connection.exec_driver_sql("ALTER TABLE observations ADD COLUMN IF NOT EXISTS validation_role VARCHAR(16)")
            connection.exec_driver_sql("ALTER TABLE observations ADD COLUMN IF NOT EXISTS microzone_code VARCHAR(80)")
            connection.exec_driver_sql("ALTER TABLE observations ADD COLUMN IF NOT EXISTS microzone_label VARCHAR(200)")
            connection.exec_driver_sql("ALTER TABLE observations ADD COLUMN IF NOT EXISTS microzone_source VARCHAR(240)")
            connection.exec_driver_sql("ALTER TABLE observations ADD COLUMN IF NOT EXISTS photo_path VARCHAR(300)")
            connection.exec_driver_sql("ALTER TABLE observations ADD COLUMN IF NOT EXISTS photo_key_hash VARCHAR(64)")
            connection.exec_driver_sql("ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS actor_username VARCHAR(40)")
            connection.exec_driver_sql("ALTER TABLE encroachment_cases ADD COLUMN IF NOT EXISTS assigned_officer VARCHAR(120)")
            connection.exec_driver_sql("ALTER TABLE encroachment_cases ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION")
            connection.exec_driver_sql("ALTER TABLE encroachment_cases ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION")
            connection.exec_driver_sql("ALTER TABLE encroachment_cases ADD COLUMN IF NOT EXISTS observation_id VARCHAR(36)")
            connection.exec_driver_sql("ALTER TABLE microzones ADD COLUMN IF NOT EXISTS source_url VARCHAR(500)")
            connection.exec_driver_sql("ALTER TABLE microzones ADD COLUMN IF NOT EXISTS source_license VARCHAR(160)")
            connection.exec_driver_sql("ALTER TABLE microzones ADD COLUMN IF NOT EXISTS source_date VARCHAR(32)")
            connection.exec_driver_sql("CREATE INDEX IF NOT EXISTS ix_regions_geom ON regions USING GIST (geom)")
            connection.exec_driver_sql("CREATE INDEX IF NOT EXISTS ix_baselines_geom ON legal_baselines USING GIST (geom)")
            connection.exec_driver_sql("CREATE INDEX IF NOT EXISTS ix_observations_geom ON observations USING GIST (geom)")
    with engine.begin() as connection:  # one case per citizen report
        connection.exec_driver_sql("CREATE UNIQUE INDEX IF NOT EXISTS ux_cases_observation ON encroachment_cases (observation_id)")
    with engine.begin() as connection:  # step names used before December 2026
        for old, new in (("flagged", "open"), ("field_inspected", "field_verified"), ("notice_issued", "field_verified"),
                         ("cleared", "resolved"), ("dismissed", "false_alarm")):
            connection.execute(encroachment_cases.update().where(encroachment_cases.c.status == old).values(status=new))
    seed_regions()


def _region_geometry(bbox: list[float]) -> dict[str, Any]:
    west, south, east, north = bbox
    return {"type": "Polygon", "coordinates": [[[west, south], [east, south], [east, north], [west, north], [west, south]]]}


def seed_regions() -> None:
    with engine.begin() as connection:
        existing = set(connection.execute(select(regions.c.id)).scalars())
        for region_id, value in settings.REGIONS.items():
            geometry_json = _region_geometry(value["bbox"])
            row = {"id": region_id, "label": value["label"], "module": value["module"],
                   "district": value["district"], "upazila": value["upazila"], "center": value["center"],
                   "bbox": value["bbox"], "geometry_json": geometry_json,
                   "aoi_source": value["aoi_source"], "created_at": now_iso()}
            if region_id in existing:
                connection.execute(regions.update().where(regions.c.id == region_id).values(**{key: val for key, val in row.items() if key != "id"}))
            else:
                connection.execute(regions.insert().values(**row))
        for region_id in getattr(settings, "RETIRED_REGIONS", ()):
            if region_id not in existing or region_id in settings.REGIONS:
                continue
            in_use = any(
                connection.execute(select(t.c.region_id).where(t.c.region_id == region_id).limit(1)).first()
                for t in metadata.sorted_tables
                if "region_id" in t.c and any(fk.column.table is regions for fk in t.c.region_id.foreign_keys)
            )
            if not in_use:
                connection.execute(regions.delete().where(regions.c.id == region_id))
        if engine.dialect.name == "postgresql":
            connection.exec_driver_sql("UPDATE regions SET geom = ST_SetSRID(ST_GeomFromGeoJSON(geometry_json::text), 4326) WHERE geom IS NULL")


def row_dict(row) -> dict[str, Any]:
    return dict(row._mapping) if row is not None else {}


# Regions created only to train/test the canal model (scripts/generate_canal_year_pairs.py --training-sites).
TRAINING_AOI_SOURCE = "canal_model_training_site"
# Places added with Scan Anywhere. A visitor's place is not listed for others until an official approves it; a removed
# one keeps its checks and cases and can be put back.
SCAN_LISTED, SCAN_WAITING, SCAN_REMOVED = "click_anywhere_nationwide_scan", "visitor_scan", "removed_scan"
UNLISTED = {TRAINING_AOI_SOURCE, SCAN_WAITING, SCAN_REMOVED}


def watched_places() -> dict[str, dict[str, Any]]:
    """Every place the site lists for everyone, by id: the built-in ones and the approved scans."""
    with engine.connect() as conn:
        rows = [row_dict(r) for r in conn.execute(select(regions).order_by(regions.c.id))]
    return {r["id"]: r for r in rows if r["aoi_source"] not in UNLISTED}


def create_job(kind: str, region_id: str, request_json: dict[str, Any]) -> str:
    job_id = str(uuid4())
    stamp = now_iso()
    with engine.begin() as connection:
        connection.execute(jobs.insert().values(id=job_id, kind=kind, region_id=region_id,
            state="queued", progress=0, message="Queued", request_json=request_json,
            result_json=None, error=None, created_at=stamp, updated_at=stamp))
    return job_id


def update_job(job_id: str, *, state: str, progress: int, message: str,
               result: dict[str, Any] | None = None, error: str | None = None) -> None:
    with engine.begin() as connection:
        values = {"state": state, "progress": max(0, min(100, progress)), "message": message,
                  "error": error, "updated_at": now_iso()}
        if result is not None:  # keep what was stored at queue time (e.g. the analysis_id) on progress updates
            values["result_json"] = result
        connection.execute(jobs.update().where(jobs.c.id == job_id).values(**values))
