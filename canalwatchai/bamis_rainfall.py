"""Read public BAMIS automatic rain-gauge observations as district context.

The source table publishes place labels but no station coordinates. Results are
therefore filtered by the pilot's district and are never treated as nearby
measurements, rainfall surfaces, warnings, or model inputs.
"""

from __future__ import annotations

import asyncio
import re
import time
from datetime import datetime, timezone
from html.parser import HTMLParser
from typing import Any
from zoneinfo import ZoneInfo

import httpx

from .settings import REGIONS


SOURCE_URL = "https://www.bamis.gov.bd/raingauge/rainfall/"
SOURCE_NAME = "Bangladesh Agro-Meteorological Information Service (BAMIS), Department of Agricultural Extension"
_CACHE_SECONDS = 10 * 60
_STALE_SECONDS = 3 * 60 * 60
_cached_rows: list[dict[str, Any]] | None = None
_cached_at: float | None = None
_cache_lock = asyncio.Lock()

_DIGIT_TRANSLATION = str.maketrans("০১২৩৪৫৬৭৮৯", "0123456789")
_BANGLA_MONTHS = {
    "জানুয়ারি": 1, "ফেব্রুয়ারি": 2, "মার্চ": 3, "এপ্রিল": 4,
    "মে": 5, "জুন": 6, "জুলাই": 7, "আগস্ট": 8,
    "সেপ্টেম্বর": 9, "অক্টোবর": 10, "নভেম্বর": 11, "ডিসেম্বর": 12,
}
_ENGLISH_MONTHS = {
    name.casefold(): index for index, name in enumerate(
        ("January", "February", "March", "April", "May", "June", "July",
         "August", "September", "October", "November", "December"), 1
    )
}


class _TableParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.tables: list[list[list[str]]] = []
        self._table_depth = 0
        self._table: list[list[str]] | None = None
        self._row: list[str] | None = None
        self._cell: list[str] | None = None

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        tag = tag.lower()
        if tag == "table":
            self._table_depth += 1
            if self._table_depth == 1:
                self._table = []
        elif self._table_depth == 1 and tag == "tr":
            self._row = []
        elif self._table_depth == 1 and tag in {"th", "td"} and self._row is not None:
            self._cell = []
        elif self._table_depth == 1 and tag == "br" and self._cell is not None:
            self._cell.append(" ")

    def handle_data(self, data: str) -> None:
        if self._cell is not None:
            self._cell.append(data)

    def handle_endtag(self, tag: str) -> None:
        tag = tag.lower()
        if self._table_depth == 1 and tag in {"th", "td"} and self._cell is not None and self._row is not None:
            self._row.append(" ".join("".join(self._cell).split()))
            self._cell = None
        elif self._table_depth == 1 and tag == "tr" and self._row is not None:
            if self._table is not None and self._row:
                self._table.append(self._row)
            self._row = None
            self._cell = None
        elif tag == "table" and self._table_depth:
            self._table_depth -= 1
            if self._table_depth == 0 and self._table is not None:
                self.tables.append(self._table)
                self._table = None


def _english_label(value: str) -> str:
    return re.split(r"\s*\(", value, maxsplit=1)[0].strip().strip(".")


def _parse_timestamp(value: str) -> datetime | None:
    normalized = value.translate(_DIGIT_TRANSLATION).strip()
    for month_name, month_number in _BANGLA_MONTHS.items():
        if month_name in normalized:
            normalized = normalized.replace(month_name, f"{month_number:02d}")
            break
    else:
        for month_name, month_number in _ENGLISH_MONTHS.items():
            match = re.search(month_name, normalized, re.IGNORECASE)
            if match:
                normalized = normalized[:match.start()] + f"{month_number:02d}" + normalized[match.end():]
                break
    match = re.search(r"(\d{1,2}):(\d{2}):(\d{2})\s+(\d{1,2})\s+(\d{1,2})\s+(\d{4})", normalized)
    if not match:
        return None
    hour, minute, second, day, month, year = (int(part) for part in match.groups())
    try:
        return datetime(year, month, day, hour, minute, second, tzinfo=timezone.utc)
    except ValueError:
        return None


def _number(value: str) -> float | None:
    normalized = value.translate(_DIGIT_TRANSLATION).strip().replace(",", "")
    if not normalized or normalized in {"-", "—", "–", "N/A", "NA"}:
        return None
    try:
        return float(normalized)
    except ValueError:
        return None


def _parse_rows(content: str) -> list[dict[str, Any]]:
    parser = _TableParser()
    parser.feed(content)
    required = {
        "division": "বিভাগ", "region": "অঞ্চল", "district": "জেলা",
        "upazila": "উপজেলা", "union": "ইউনিয়ন", "time": "পর্যবেক্ষণের",
        "rainfall": "বৃষ্টিপাত",
    }
    for table in parser.tables:
        for header_index, header in enumerate(table):
            normalized = [" ".join(cell.split()) for cell in header]
            if not all(any(term in cell for cell in normalized) for term in required.values()):
                continue
            indexes: dict[str, int] = {}
            for key, term in required.items():
                indexes[key] = next(index for index, cell in enumerate(normalized) if term in cell)
            records_by_station: dict[tuple[str, str, str], tuple[datetime | None, dict[str, Any]]] = {}
            for row in table[header_index + 1:]:
                if max(indexes.values()) >= len(row):
                    continue
                district = _english_label(row[indexes["district"]])
                upazila = _english_label(row[indexes["upazila"]])
                union = _english_label(row[indexes["union"]])
                if not district or not upazila or not union:
                    continue
                raw_time = row[indexes["time"]].strip()
                parsed_time = _parse_timestamp(raw_time)
                local_time = parsed_time.astimezone(ZoneInfo("Asia/Dhaka")) if parsed_time else None
                record = {
                    "division": _english_label(row[indexes["division"]]),
                    "region": _english_label(row[indexes["region"]]),
                    "district": district,
                    "upazila": upazila,
                    "union": union,
                    "observed_at_raw": raw_time,
                    "observed_at_utc": parsed_time.isoformat() if parsed_time else None,
                    "observed_at_local": local_time.isoformat() if local_time else None,
                    "rainfall_mm": _number(row[indexes["rainfall"]]),
                    "rainfall_raw": row[indexes["rainfall"]].strip(),
                }
                key = (district.casefold(), upazila.casefold(), union.casefold())
                existing = records_by_station.get(key)
                if existing is None or (parsed_time is not None and
                                         (existing[0] is None or parsed_time > existing[0])):
                    records_by_station[key] = (parsed_time, record)
            if records_by_station:
                return sorted(
                    (item[1] for item in records_by_station.values()),
                    key=lambda item: item["observed_at_utc"] or "",
                    reverse=True,
                )
    raise ValueError("BAMIS returned no recognizable automatic rain-gauge table.")


async def _source_rows() -> tuple[list[dict[str, Any]] | None, str, int | None]:
    global _cached_rows, _cached_at
    now = time.monotonic()
    if _cached_rows is not None and _cached_at is not None and now - _cached_at < _CACHE_SECONDS:
        return _cached_rows, "available", int(now - _cached_at)
    async with _cache_lock:
        now = time.monotonic()
        if _cached_rows is not None and _cached_at is not None and now - _cached_at < _CACHE_SECONDS:
            return _cached_rows, "available", int(now - _cached_at)
        try:
            async with httpx.AsyncClient(timeout=25.0, follow_redirects=True,
                                         headers={"User-Agent": "CanalWatchAI/0.1"}) as client:
                response = await client.get(SOURCE_URL)
                response.raise_for_status()
            rows = _parse_rows(response.text)
            _cached_rows = rows
            _cached_at = time.monotonic()
            return rows, "available", 0
        except (httpx.HTTPError, ValueError, UnicodeError):
            if _cached_rows is not None and _cached_at is not None:
                age = int(time.monotonic() - _cached_at)
                if age <= _STALE_SECONDS:
                    return _cached_rows, "stale_fallback", age
            return None, "temporarily_unavailable", None


async def observations_for_region(region_id: str) -> dict[str, Any]:
    region = REGIONS.get(region_id)
    if region is None:
        return {"region_id": region_id, "status": "unknown_region", "observations": []}
    all_rows, source_status, stale_age = await _source_rows()
    if all_rows is None:
        return {
            "region_id": region_id,
            "district": region["district"],
            "status": source_status,
            "source": SOURCE_NAME,
            "source_url": SOURCE_URL,
            "observations": [],
            "notice": "The BAMIS automatic rain-gauge page could not be read. No rainfall value is inferred or carried into analysis.",
        }
    target_district = str(region["district"]).casefold()
    target_upazila = str(region.get("upazila", "")).casefold()
    matches = [row for row in all_rows if row["district"].casefold() == target_district]
    upazila_matches = [row for row in matches if row["upazila"].casefold() == target_upazila]
    other_district_rows = [row for row in matches if row["upazila"].casefold() != target_upazila]
    prioritized_rows = (upazila_matches + other_district_rows)[:12]
    observations = [
        {**row, "match_level": "pilot_upazila" if row["upazila"].casefold() == target_upazila else "district_context"}
        for row in prioritized_rows
    ]
    status = source_status if matches else "no_matching_stations"
    return {
        "region_id": region_id,
        "district": region["district"],
        "pilot_upazila": region.get("upazila"),
        "status": status,
        "source": SOURCE_NAME,
        "source_url": SOURCE_URL,
        "fetched_at_utc": datetime.now(timezone.utc).isoformat(),
        "cache_age_seconds": stale_age,
        "spatial_match": "district_name_only",
        "upazila_match_status": (
            "exact_upazila_name_match" if upazila_matches else
            "district_only" if matches else "no_district_match"
        ),
        "exact_upazila_match_count": len(upazila_matches),
        "observations": observations,
        "notice": (
            f"{len(upazila_matches)} row(s) match the pilot upazila name {region.get('upazila')}; coordinates are not published, so proximity to the pilot area is unverified. Other rows match only district {region['district']}. These are reference context, not a rainfall surface, forecast, warning, or analysis input."
            if upazila_matches else
            f"No returned station row matches pilot upazila {region.get('upazila')}. Listed stations match district {region['district']} only, and the source page does not publish coordinates. They are district context, not nearest-to-AOI values, a rainfall surface, forecast, warning, or analysis input."
            if matches else
            f"The live page is readable, but it currently has no automatic gauge rows matching pilot district {region['district']}. No nearest station is inferred."
        ),
    }
