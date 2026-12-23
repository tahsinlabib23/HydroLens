"""Cut the Bangladesh box out of the daily Protomaps world file (OpenStreetMap data, ODbL) for the map background.

Only the needed parts are downloaded (about 192 MB at the default detail). Re-run now and then to pick up new roads.
Output: .data/reference/basemap/bangladesh.pmtiles   (PMTiles v3, https://github.com/protomaps/PMTiles)

  python scripts/build_bd_basemap.py [--build 20261222] [--maxzoom 14]
"""
from __future__ import annotations

import argparse
import bisect
import gzip
import json
import math
import struct
import sys
import threading
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from canalwatchai import settings  # noqa: E402

OUT = settings.DATA_DIR / "reference" / "basemap" / "bangladesh.pmtiles"
BUILDS = "https://build.protomaps.com/{}.pmtiles"
BBOX = (88.0, 20.55, 92.72, 26.66)  # west, south, east, north
MERGE_GAP = 64_000      # read across gaps smaller than this instead of making another request
MAX_CHUNK = 8_000_000
ROOT_LIMIT = 16_257     # header + root directory must fit in the first 16 KiB
HEADER = "<7sB11Q4B2B4iB2i"


def read_range(url: str, offset: int, length: int) -> bytes:
    req = urllib.request.Request(url, headers={"Range": f"bytes={offset}-{offset + length - 1}", "User-Agent": "pmtiles-extract"})
    for attempt in range(5):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                if r.status != 206:
                    raise RuntimeError(f"server ignored the range request (HTTP {r.status})")
                data = r.read()
            if len(data) == length:
                return data
        except (OSError, urllib.error.URLError):
            if attempt == 4:
                raise
        time.sleep(2 * (attempt + 1))
    raise RuntimeError("short read")


def decode_dir(raw: bytes) -> list[tuple[int, int, int, int]]:
    """[(tile id, run length, byte length, offset)]; run length 0 points at a leaf directory."""
    b, p = gzip.decompress(raw), 0

    def varint() -> int:
        nonlocal p
        r = s = 0
        while True:
            c = b[p]
            p += 1
            r |= (c & 127) << s
            s += 7
            if c < 128:
                return r
    n, ids, last = varint(), [], 0
    for _ in range(n):
        last += varint()
        ids.append(last)
    runs, lens, offs = [varint() for _ in range(n)], [varint() for _ in range(n)], []
    for i in range(n):
        v = varint()
        offs.append(offs[-1] + lens[i - 1] if v == 0 and i else v - 1)
    return list(zip(ids, runs, lens, offs))


def encode_dir(entries: list[tuple[int, int, int, int]]) -> bytes:
    out = bytearray()

    def varint(v: int) -> None:
        while v > 127:
            out.append((v & 127) | 128)
            v >>= 7
        out.append(v)
    varint(len(entries))
    last = 0
    for e in entries:
        varint(e[0] - last)
        last = e[0]
    for k in (1, 2):
        for e in entries:
            varint(e[k])
    for i, e in enumerate(entries):
        varint(0 if i and e[3] == entries[i - 1][3] + entries[i - 1][2] else e[3] + 1)
    return gzip.compress(bytes(out), mtime=0)


def tile_id(z: int, x: int, y: int) -> int:
    """PMTiles id: tiles of all lower zooms, then the position on the Hilbert curve."""
    d, s = ((1 << (2 * z)) - 1) // 3, (1 << z) >> 1
    while s:
        rx, ry = int(bool(x & s)), int(bool(y & s))
        d += s * s * ((3 * rx) ^ ry)
        x, y = x & (s - 1), y & (s - 1)
        if not ry:
            if rx:
                x, y = s - 1 - x, s - 1 - y
            x, y = y, x
        s >>= 1
    return d


def box_tiles(z: int, bbox=BBOX) -> list[int]:
    n = 1 << z
    row = lambda lat: int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n)  # noqa: E731
    col = lambda lon: int((lon + 180) / 360 * n)  # noqa: E731
    return [tile_id(z, x, y) for x in range(col(bbox[0]), col(bbox[2]) + 1) for y in range(row(bbox[3]), row(bbox[1]) + 1)]


def newest_build() -> str:
    for back in range(1, 7):
        day = f"{date.today() - timedelta(days=back):%Y%m%d}"
        try:
            read_range(BUILDS.format(day), 0, 127)
            return day
        except Exception:  # noqa: BLE001 - not published yet, try the day before
            continue
    raise SystemExit("No recent Protomaps build found")


def find_tiles(url: str, head: tuple, wanted: list[int]) -> list[tuple[int, int, int]]:
    """[(tile id, offset, length)] in the world file's tile data, for the wanted ids that exist."""
    root = decode_dir(read_range(url, head[2], head[3]))
    starts = [e[0] for e in root]
    groups: dict[int, list[int]] = {}
    for t in wanted:
        groups.setdefault(bisect.bisect_right(starts, t) - 1, []).append(t)

    def look(i: int) -> list[tuple[int, int, int]]:
        entries = [root[i]] if root[i][1] else decode_dir(read_range(url, head[6] + root[i][3], root[i][2]))
        ids, found = [e[0] for e in entries], []
        for t in groups[i]:
            j = bisect.bisect_right(ids, t) - 1
            if j >= 0 and t < ids[j] + entries[j][1]:
                found.append((t, entries[j][3], entries[j][2]))
        return found
    with ThreadPoolExecutor(6) as pool:
        return sorted(t for part in pool.map(look, groups) for t in part)


def plan_chunks(blobs: list[tuple[int, int]]) -> list[tuple[int, int, list[tuple[int, int]]]]:
    """Merge neighbouring (offset, length) blobs into [(start, end, blobs)] downloads."""
    chunks: list[list] = []
    for off, n in sorted(blobs):
        if chunks and off - chunks[-1][1] <= MERGE_GAP and off + n - chunks[-1][0] <= MAX_CHUNK:
            chunks[-1][1] = max(chunks[-1][1], off + n)
            chunks[-1][2].append((off, n))
        else:
            chunks.append([off, off + n, [(off, n)]])
    return [tuple(c) for c in chunks]


def directories(entries: list[tuple[int, int, int, int]]) -> tuple[bytes, bytes]:
    root = encode_dir(entries)
    if len(root) <= ROOT_LIMIT:
        return root, b""
    size = 4096
    while True:
        leaves, pointers = bytearray(), []
        for i in range(0, len(entries), size):
            leaf = encode_dir(entries[i:i + size])
            pointers.append((entries[i][0], 0, len(leaf), len(leaves)))
            leaves += leaf
        root = encode_dir(pointers)
        if len(root) <= ROOT_LIMIT:
            return root, bytes(leaves)
        size *= 2


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--build", help="date of the world file, YYYYMMDD (default: newest)")
    ap.add_argument("--maxzoom", type=int, default=14)
    args = ap.parse_args()
    build = args.build or newest_build()
    url = BUILDS.format(build)
    head = struct.unpack(HEADER, read_range(url, 0, 127))
    if head[0] != b"PMTiles" or head[1] != 3 or head[14] != 2:
        raise SystemExit("Unexpected file format")
    maxzoom = min(args.maxzoom, head[18])
    tiles = find_tiles(url, head, [t for z in range(maxzoom + 1) for t in box_tiles(z)])
    blobs = sorted({(o, n) for _, o, n in tiles})
    chunks = plan_chunks(blobs)
    total = sum(e - s for s, e, _ in chunks)
    print(f"build {build}: {len(tiles)} tiles, {total / 1e6:.0f} MB in {len(chunks)} parts", flush=True)

    # tile data in the order the tiles are used, so the new file is "clustered" like the source
    new_offset, position = {}, 0
    for _, o, n in tiles:
        if o not in new_offset:
            new_offset[o] = position
            position += n
    entries: list[list[int]] = []
    for t, o, n in tiles:
        e = entries[-1] if entries else None
        if e and e[3] == new_offset[o] and t == e[0] + e[1]:
            e[1] += 1
        else:
            entries.append([t, 1, n, new_offset[o]])
    root, leaves = directories([tuple(e) for e in entries])
    metadata = read_range(url, head[4], head[5])
    o_meta = 127 + len(root)
    o_leaf = o_meta + len(metadata)
    o_data = o_leaf + len(leaves)
    e7 = [round(v * 1e7) for v in BBOX]
    header = struct.pack(HEADER, b"PMTiles", 3, 127, len(root), o_meta, len(metadata), o_leaf, len(leaves), o_data, position,
                         len(tiles), len(entries), len(blobs), 1, 2, head[15], head[16], 0, maxzoom, *e7, 7,
                         round(90.36 * 1e7), round(23.7 * 1e7))
    OUT.parent.mkdir(parents=True, exist_ok=True)
    tmp = OUT.with_suffix(".part")
    lock, done, t0 = threading.Lock(), [0, 0], time.time()
    with tmp.open("wb") as fh:
        fh.write(header + root + metadata + leaves)
        fh.truncate(o_data + position)

        def fetch(chunk) -> None:
            start, end, inside = chunk
            data = read_range(url, head[8] + start, end - start)
            with lock:
                for o, n in inside:
                    fh.seek(o_data + new_offset[o])
                    fh.write(data[o - start:o - start + n])
                done[0] += end - start
                if done[0] - done[1] > 20e6 or done[0] == total:
                    done[1] = done[0]
                    print(f"  {done[0] / 1e6:.0f} / {total / 1e6:.0f} MB, {time.time() - t0:.0f} s", flush=True)
        with ThreadPoolExecutor(6) as pool:
            list(pool.map(fetch, chunks))
    tmp.replace(OUT)
    OUT.with_suffix(".json").write_text(json.dumps({
        "source": url, "build": build, "bbox": BBOX, "maxzoom": maxzoom, "bytes": OUT.stat().st_size,
        "licence": "OpenStreetMap contributors, ODbL; tiles by Protomaps"}, indent=1), encoding="utf-8")
    print(f"wrote {OUT} ({OUT.stat().st_size / 1e6:.0f} MB)")


if __name__ == "__main__":
    main()
