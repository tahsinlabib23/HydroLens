"""Download building points near the bank-risk strips from the VIDA Google + Microsoft + OpenStreetMap file (ODbL 1.0).

The Bangladesh file is 5.5 GB; only the parts within about 2 km of the risk-map reaches are read (about 170 MB, no
outlines). Writes .data/reference/river_homes/buildings.parquet: lon, lat, area_m2, confidence, source, and the boxes it covers.
"""
from __future__ import annotations

import io
import json
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import httpx
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from canalwatchai import settings  # noqa: E402

URL = ("https://data.source.coop/vida/google-microsoft-osm-open-buildings/geoparquet/by_country/"
       "country_iso=BGD/BGD.parquet")
OUT = settings.DATA_DIR / "reference" / "river_homes" / "buildings.parquet"
STRIPS = settings.DATA_DIR / "reference" / "bank_risk" / "bank_risk_strips.geojson"
PAD = 0.02           # degrees, about 2 km
LIMIT = 260_000_000  # stop if far more than expected would be downloaded
BBOX = ["bbox.xmin", "bbox.ymin", "bbox.xmax", "bbox.ymax"]
client = httpx.Client(timeout=60, follow_redirects=True)
lock, got = threading.Lock(), 0


class Remote(io.RawIOBase):
    """The online file, read piece by piece with Range requests."""

    def __init__(self, size: int):
        self.size, self.pos = size, 0

    def readable(self): return True
    def seekable(self): return True
    def tell(self): return self.pos

    def seek(self, off, whence=0):
        self.pos = off + (0, self.pos, self.size)[whence]
        return self.pos

    def read(self, n=-1):
        global got
        n = self.size - self.pos if n is None or n < 0 else min(n, self.size - self.pos)
        if n <= 0:
            return b""
        with lock:
            got += n
            if got > LIMIT:
                raise SystemExit("Stopped: more data than expected.")
        for attempt in range(5):
            try:
                r = client.get(URL, headers={"Range": f"bytes={self.pos}-{self.pos + n - 1}"})
                if r.status_code == 206 and len(r.content) == n:
                    self.pos += n
                    return r.content
            except httpx.HTTPError:
                pass
            time.sleep(2 ** attempt)
        raise OSError("The download failed after 5 tries.")


def reaches() -> list[list[float]]:
    boxes: dict[str, list[float]] = {}

    def walk(c):
        if isinstance(c[0], (int, float)):
            yield c
        else:
            for x in c:
                yield from walk(x)
    for f in json.loads(STRIPS.read_text(encoding="utf-8"))["features"]:
        b = boxes.setdefault(f["properties"]["reach"], [999, 999, -999, -999])
        for x, y, *_ in walk(f["geometry"]["coordinates"]):
            b[:] = [min(b[0], x), min(b[1], y), max(b[2], x), max(b[3], y)]
    return [[b[0] - PAD, b[1] - PAD, b[2] + PAD, b[3] + PAD] for b in boxes.values()]


def main() -> None:
    size = int(client.head(URL).raise_for_status().headers["content-length"])
    meta = pq.ParquetFile(Remote(size)).metadata
    ix = {meta.row_group(0).column(i).path_in_schema: i for i in range(meta.num_columns)}
    boxes = reaches()

    def near(k: int) -> bool:
        x0, y0, x1, y1 = (meta.row_group(k).column(ix[c]).statistics for c in BBOX)
        return any(x0.min <= b[2] and x1.max >= b[0] and y0.min <= b[3] and y1.max >= b[1] for b in boxes)
    groups = [k for k in range(meta.num_row_groups) if near(k)]
    print(f"{len(groups)} of {meta.num_row_groups} parts needed", flush=True)

    def part(k: int) -> pa.Table:
        f = pq.ParquetFile(Remote(size), metadata=meta, pre_buffer=True)
        t = f.read_row_group(k, columns=["bf_source", "confidence", "area_in_meters", "bbox"], use_threads=False)
        b = t.column("bbox").combine_chunks()
        mid = lambda a, c: pc.divide(pc.add(pc.struct_field(b, a), pc.struct_field(b, c)), 2.0)  # noqa: E731
        lon, lat = mid("xmin", "xmax"), mid("ymin", "ymax")
        keep = None
        for w, s, e, n in boxes:
            m = pc.and_(pc.and_(pc.greater_equal(lon, w), pc.less_equal(lon, e)),
                        pc.and_(pc.greater_equal(lat, s), pc.less_equal(lat, n)))
            keep = m if keep is None else pc.or_(keep, m)
        return pa.table({"lon": lon, "lat": lat, "area_m2": t.column("area_in_meters").cast(pa.float32()),
                         "confidence": t.column("confidence").cast(pa.float32()),
                         "source": t.column("bf_source").cast(pa.string())}).filter(keep)
    with ThreadPoolExecutor(8) as ex:
        table = pa.concat_tables(ex.map(part, groups))
    table = table.replace_schema_metadata({"boxes": json.dumps(boxes)})
    OUT.parent.mkdir(parents=True, exist_ok=True)
    tmp = OUT.with_suffix(".part")
    pq.write_table(table, tmp, compression="zstd")
    tmp.replace(OUT)
    print(f"{table.num_rows} buildings saved, {got / 1e6:.0f} MB downloaded -> {OUT}")


if __name__ == "__main__":
    main()
