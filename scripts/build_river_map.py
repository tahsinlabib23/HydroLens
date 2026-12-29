"""Draw Bangladesh's rivers from recent Sentinel-2 images, for the map background.

The rivers on the street map were traced by hand and are years out of date where the river moves. This reads the clearest
dry-season images (free, Planetary Computer), marks water with the same test as the app's own checks, and writes picture
tiles that cover the old river: water where the satellite saw river, land where the street map still draws river.
Needs the street map file first (scripts/build_bd_basemap.py). Re-run once a year after the monsoon.
Output: .data/reference/basemap/rivers.pmtiles

  python scripts/build_river_map.py [--around 2026-11-29] [--bbox W S E N]     (--bbox: only read this part)
"""
from __future__ import annotations

import argparse
import gzip
import io
import json
import struct
import sys
import time
import warnings
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from functools import lru_cache
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

import build_bd_basemap as bb  # noqa: E402
from canalwatchai import settings  # noqa: E402

STREET = settings.DATA_DIR / "reference" / "basemap" / "bangladesh.pmtiles"
OUT = STREET.with_name("rivers.pmtiles")
CACHE = settings.DATA_DIR / "cache" / "river_map"
WATER, LAND = (189, 215, 224), (226, 223, 218)  # the street map's own water and land colours
ZOOM, MIN_ZOOM, BLOCK_ZOOM = 13, 9, 11   # finest tiles are about 17 m a pixel; images are read one block at a time
BLOCK = 256 << (ZOOM - BLOCK_ZOOM)
WORLD = 20037508.342789244
PIXEL = 2 * WORLD / (256 << ZOOM)
MNDWI_WATER = 0.05       # as in the app's checks
NOT_CLEAR = (0, 1, 3, 8, 9, 10, 11)
NEAR_RIVER = 60          # pixels (about 1 km) around the drawn river that are read
WIDE = 4                 # rivers narrower than about 2 * WIDE + 1 pixels stay as drawn
ESTUARY_ROW = 892        # block row (about 22.8 N); south of it wide river is often drawn as plain "water"
# Shrimp ponds (southwest) and haors (northeast) touch the rivers and would be drawn as river. The rivers there hardly
# move, so only water this close to the drawn river counts. Boxes are west, south, east, north.
STEADY = ((88.0, 21.4, 90.05, 23.3), (90.6, 23.95, 92.7, 25.4))
STEADY_REACH = 6         # pixels (about 100 m)
MARGIN = 256             # pixels of neighbouring blocks looked at, so shapes do not break at block edges
DISK = np.hypot(*np.mgrid[-WIDE:WIDE + 1, -WIDE:WIDE + 1]) <= WIDE + 0.3
MIN_WATER = 60           # pixels; smaller specks of water are ponds or noise


# ---- the river as the street map draws it ----
def _fields(b: bytes):
    p, end = 0, len(b)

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
    while p < end:
        key = varint()
        if key & 7 == 0:
            yield key >> 3, varint()
        else:
            n = varint() if key & 7 == 2 else (8 if key & 7 == 1 else 4)
            yield key >> 3, b[p:p + n]
            p += n


def _numbers(b: bytes) -> list[int]:
    out, r, s = [], 0, 0
    for c in b:
        r |= (c & 127) << s
        s += 7
        if c < 128:
            out.append(r)
            r = s = 0
    return out


def water_shapes(tile: bytes) -> list[tuple[str, list[list[tuple[int, int]]]]]:
    """[(kind, rings)] of the water areas in one vector tile, in tile units (0-4096)."""
    out = []
    for field, layer in _fields(tile):
        if field != 3:
            continue
        parts = list(_fields(layer))
        if next(v for f, v in parts if f == 1) != b"water":
            continue
        keys = [v.decode() for f, v in parts if f == 3]
        values = [next((x.decode() for g, x in _fields(v) if g == 1), "") for f, v in parts if f == 4]
        for f, v in parts:
            if f != 2:
                continue
            feature = dict(_fields(v))
            if feature.get(3) != 3:
                continue
            tags = _numbers(feature.get(2, b""))
            props = {keys[a]: values[c] for a, c in zip(tags[::2], tags[1::2])}
            kind = props.get("kind_detail") or props.get("kind", "")
            rings, ring, x, y, g, i = [], [], 0, 0, _numbers(feature[4]), 0
            while i < len(g):
                op, count = g[i] & 7, g[i] >> 3
                i += 1
                if op == 7:
                    rings.append(ring)
                    ring = []
                    continue
                for _ in range(count):
                    x += (g[i] >> 1) ^ -(g[i] & 1)
                    y += (g[i + 1] >> 1) ^ -(g[i + 1] & 1)
                    i += 2
                    ring.append((x, y))
            out.append((kind, rings))
    return out


def draw_shapes(shapes, kinds: set[str], size: int) -> np.ndarray:
    im = Image.new("1", (size, size))
    d, k = ImageDraw.Draw(im), size / 4096
    for kind, rings in shapes:
        if kind not in kinds:
            continue
        for ring in rings:  # outer rings run one way, holes the other
            area = sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(ring, ring[1:] + ring[:1]))
            if len(ring) > 2:
                d.polygon([(x * k, y * k) for x, y in ring], fill=1 if area > 0 else 0)
    return np.asarray(im)


class StreetMap:
    def __init__(self, path: Path):
        self.fh = path.open("rb")
        self.head = struct.unpack(bb.HEADER, self.fh.read(127))
        self.entries = {}
        stack = [(self.head[2], self.head[3])]
        while stack:
            for t, run, n, off in bb.decode_dir(self._read(*stack.pop())):
                if run == 0:
                    stack.append((self.head[6] + off, n))
                for i in range(run):
                    self.entries[t + i] = (off, n)

    def _read(self, off: int, n: int) -> bytes:
        self.fh.seek(off)
        return self.fh.read(n)

    def tile(self, z: int, x: int, y: int) -> bytes | None:
        e = self.entries.get(bb.tile_id(z, x, y))
        return gzip.decompress(self._read(self.head[8] + e[0], e[1])) if e else None


def tile_range(bbox, z: int) -> tuple[int, int, int, int]:
    n = 1 << z
    col = lambda lon: int((lon + 180) / 360 * n)  # noqa: E731
    row = lambda lat: int((1 - np.arcsinh(np.tan(np.radians(lat))) / np.pi) / 2 * n)  # noqa: E731
    return col(bbox[0]), row(bbox[3]), col(bbox[2]) + 1, row(bbox[1]) + 1


def drawn_river(street: StreetMap, x: int, y: int) -> np.ndarray:
    """River areas in one block, as the street map draws them."""
    out = np.zeros((BLOCK, BLOCK), dtype=bool)
    kinds = {"river", "water"} if y >= ESTUARY_ROW else {"river"}
    for i in (0, 1):
        for j in (0, 1):
            raw = street.tile(BLOCK_ZOOM + 1, x * 2 + i, y * 2 + j)
            if raw:
                out[j * 512:j * 512 + 512, i * 512:i * 512 + 512] = draw_shapes(water_shapes(raw), kinds, 512)
    return out


# ---- the river as the satellite sees it ----
def country():
    """Bangladesh with a margin, so no river along the border is missed."""
    from shapely.geometry import shape
    from shapely.ops import unary_union
    from canalwatchai import basemap
    return unary_union([shape(f["geometry"]).buffer(0.03) for f in basemap.load_basemap()["regions"]["features"]])


def find_images(bbox, around: date) -> list:
    from pystac_client import Client
    found = {}
    client = Client.open(settings.STAC_URL)
    spans = [(around + timedelta(days=d), around + timedelta(days=d + 9)) for d in range(-15, 25, 10)]

    def look(span):
        return list(client.search(collections=["sentinel-2-l2a"], bbox=bbox, datetime=f"{span[0]}/{span[1]}",
                                  query={"eo:cloud_cover": {"lt": 30}}, max_items=2000).items())
    with ThreadPoolExecutor(4) as pool:
        for part in pool.map(look, spans):
            found.update({i.id: i for i in part})
    return list(found.values())


def read_block(x: int, y: int, images: list, around: date, max_images: int = 6) -> np.ndarray:
    """0 not seen, 1 land, 2 water, from the clearest images nearest the wanted date."""
    import planetary_computer
    import rasterio
    from rasterio.transform import from_origin
    from rasterio.warp import Resampling, transform_geom
    from rasterio.vrt import WarpedVRT
    from shapely.geometry import box, shape
    from canalwatchai.analysis import s2_reflectance_offset
    side = 2 * WORLD / (1 << BLOCK_ZOOM)
    west, north = -WORLD + x * side, WORLD - y * side
    ring = {"type": "Polygon", "coordinates": [[(west, north), (west + side, north), (west + side, north - side), (west, north - side), (west, north)]]}
    here = shape(transform_geom("EPSG:3857", "EPSG:4326", ring))
    choices = []
    for item in images:
        part = shape(item.geometry).intersection(here)
        if part.area > 0.001 * here.area:
            cost = item.properties["eo:cloud_cover"] + abs((item.datetime.date() - around).days) * 0.3
            choices.append((cost + (1 - part.area / here.area) * 40, item.id, item, part))
    choices.sort(key=lambda c: c[:2])
    out = np.zeros((BLOCK, BLOCK), dtype="uint8")
    unsure = np.zeros_like(out)  # "cloud" may just be bright sand; used only where nothing better exists
    grid = {"crs": "EPSG:3857", "transform": from_origin(west, north, PIXEL, PIXEL), "width": BLOCK, "height": BLOCK}

    def read(item, band):
        for attempt in range(4):
            try:
                with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_MAX_RETRY=3, GDAL_HTTP_RETRY_DELAY=1):
                    with rasterio.open(planetary_computer.sign(item.assets[band].href), **({"OVERVIEW_LEVEL": 0} if band == "B03" else {})) as src:
                        how = Resampling.nearest if band == "SCL" else Resampling.bilinear
                        with WarpedVRT(src, resampling=how, src_nodata=0, nodata=0, **grid) as v:
                            return v.read(1)
            except rasterio.errors.RasterioError:
                if attempt == 3:
                    raise
                time.sleep(2 * (attempt + 1))
    missing = here  # B03 is read at half detail (20 m), the same as B11: a quarter of the data
    for _ in range(max_images):
        # first the parts no image has covered yet, then holes left by cloud
        pick = next((c for c in choices if c[3].intersection(missing).area > 0.002 * here.area), None)
        if pick is None:
            if not choices or (out > 0).mean() > 0.995:
                break
            pick = choices[0]
        choices.remove(pick)
        item, missing = pick[2], missing.difference(pick[3])
        scl = read(item, "SCL")
        seen = scl > 0
        clear = seen & ~np.isin(scl, NOT_CLEAR)
        if not ((out == 0) & (clear | (seen & (unsure == 0)))).any():
            continue
        green, swir = (read(item, b).astype("float32") / 10000 + s2_reflectance_offset(item) for b in ("B03", "B11"))
        green, swir = np.clip(green, 1e-4, None), np.clip(swir, 1e-4, None)
        answer = np.where((green - swir) / (green + swir) > MNDWI_WATER, 2, 1).astype("uint8")
        out = np.where((out == 0) & clear, answer, out)
        unsure = np.where((unsure == 0) & seen, answer, unsure)
    return np.where(out == 0, unsure, out)


# ---- the picture ----
def paint(seen: np.ndarray, river: np.ndarray, steady: bool = False) -> np.ndarray:
    """0 keep the street map, 1 land over the old river, 2 river."""
    wide = ndimage.binary_opening(river, DISK)
    wide = ndimage.binary_dilation(wide, iterations=2) & river
    water = seen == 2
    if steady:
        water &= ndimage.binary_dilation(river, iterations=STEADY_REACH)
    labels, n = ndimage.label(water)
    size = np.bincount(labels.ravel(), minlength=n + 1)
    touching = np.bincount(labels.ravel(), weights=wide.ravel(), minlength=n + 1)
    keep = (size >= MIN_WATER) & (touching >= 20)
    keep[0] = False
    is_river = keep[labels]
    out = np.zeros(seen.shape, dtype="uint8")
    edge = ndimage.binary_dilation(wide, iterations=1)  # hides the blurred rim of the old river
    out[edge & (seen == 1)] = 1
    out[is_river] = 2
    return out


def _png(part: np.ndarray, few_colours: bool) -> bytes:
    rgb = part[..., :3] * 255 / np.maximum(part[..., 3:], 1)
    im = Image.fromarray(np.dstack([rgb, part[..., 3]]).round().clip(0, 255).astype("uint8"))
    buf = io.BytesIO()
    (im.quantize(4) if few_colours else im).save(buf, "PNG", optimize=True)
    return buf.getvalue()


def _halve(a: np.ndarray) -> np.ndarray:
    return (a[::2, ::2] + a[1::2, ::2] + a[::2, 1::2] + a[1::2, 1::2]) / 4


def tiles_from(blocks) -> dict[tuple[int, int, int], bytes]:
    """PNG tiles for every zoom from ((x, y), classes) blocks; coarser tiles are averages of the finer ones."""
    tiles, level = {}, {}
    for (bx, by), classes in blocks:
        colour = np.zeros((*classes.shape, 4), dtype="float32")
        colour[classes == 1] = (*LAND, 255)
        colour[classes == 2] = (*WATER, 255)
        for z in range(ZOOM, BLOCK_ZOOM - 1, -1):
            n = colour.shape[0] // 256
            for ty in range(n):
                for tx in range(n):
                    part = colour[ty * 256:(ty + 1) * 256, tx * 256:(tx + 1) * 256]
                    if part[..., 3].any():
                        tiles[z, bx * n + tx, by * n + ty] = _png(part, z == ZOOM)
            if z > BLOCK_ZOOM:
                colour = _halve(colour)
        if colour[..., 3].any():
            level[bx, by] = colour
    for z in range(BLOCK_ZOOM - 1, MIN_ZOOM - 1, -1):
        parents: dict = {}
        for (x, y), colour in level.items():
            parent = parents.setdefault((x // 2, y // 2), np.zeros((256, 256, 4), dtype="float32"))
            parent[y % 2 * 128:y % 2 * 128 + 128, x % 2 * 128:x % 2 * 128 + 128] = _halve(colour)
        level = parents
        tiles.update({(z, x, y): _png(c, False) for (x, y), c in level.items()})
    return tiles


def write_pmtiles(path: Path, tiles: dict[tuple[int, int, int], bytes], metadata: dict) -> None:
    blob, entries, places = bytearray(), [], {}
    for t, data in sorted((bb.tile_id(*k), v) for k, v in tiles.items()):
        if data not in places:
            places[data] = len(blob)
            blob += data
        last = entries[-1] if entries else None
        if last and last[3] == places[data] and t == last[0] + last[1]:
            last[1] += 1
        else:
            entries.append([t, 1, len(data), places[data]])
    root, leaves = bb.directories([tuple(e) for e in entries])
    meta = gzip.compress(json.dumps(metadata).encode())
    o_leaf = 127 + len(root) + len(meta)
    zooms = [k[0] for k in tiles]
    head = struct.pack(bb.HEADER, b"PMTiles", 3, 127, len(root), 127 + len(root), len(meta), o_leaf, len(leaves), o_leaf + len(leaves),
                       len(blob), len(tiles), len(entries), len(places), 1, 2, 1, 2, min(zooms), max(zooms),
                       *(round(v * 1e7) for v in bb.BBOX), 7, round(90.36 * 1e7), round(23.7 * 1e7))
    tmp = path.with_suffix(".part")
    tmp.write_bytes(head + root + meta + leaves + blob)
    for attempt in range(6):  # Windows refuses while the app is sending the old file to a browser
        try:
            tmp.replace(path)
            return
        except PermissionError:
            if attempt == 5:
                raise
            time.sleep(5)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--around", type=date.fromisoformat, default=date(date.today().year - (date.today().month < 12), 11, 29))
    ap.add_argument("--bbox", type=float, nargs=4, default=bb.BBOX)
    ap.add_argument("--count", action="store_true", help="only say how much there is to read")
    ap.add_argument("--out", type=Path, default=OUT)
    args = ap.parse_args()
    warnings.filterwarnings("ignore")
    t0 = time.time()
    x0, y0, x1, y1 = tile_range(args.bbox, BLOCK_ZOOM)
    street = StreetMap(STREET)
    river = {}
    for x in range(x0 - 1, x1 + 1):
        for y in range(y0 - 1, y1 + 1):
            r = drawn_river(street, x, y)
            if r.any():
                river[x, y] = np.packbits(r)

    def around_block(get, x: int, y: int) -> np.ndarray:
        """The block with a margin from its neighbours."""
        rows = [np.hstack([get(x + i, y + j)[(slice(-MARGIN, None), slice(None), slice(MARGIN))[j + 1],
                                             (slice(-MARGIN, None), slice(None), slice(MARGIN))[i + 1]] for i in (-1, 0, 1)])
                for j in (-1, 0, 1)]
        return np.vstack(rows)

    def river_at(x: int, y: int) -> np.ndarray:
        r = river.get((x, y))
        return np.zeros((BLOCK, BLOCK), dtype=bool) if r is None else np.unpackbits(r).reshape(BLOCK, BLOCK).astype(bool)

    from shapely.geometry import box
    from shapely.prepared import prep
    inside, todo, cut = prep(country()), [], MARGIN - NEAR_RIVER
    lon = lambda x: x / (1 << BLOCK_ZOOM) * 360 - 180  # noqa: E731
    lat = lambda y: np.degrees(np.arctan(np.sinh(np.pi * (1 - 2 * y / (1 << BLOCK_ZOOM)))))  # noqa: E731
    for x in range(x0, x1):
        for y in range(y0, y1):
            if (any((x + i, y + j) in river for i in (-1, 0, 1) for j in (-1, 0, 1))
                    and inside.intersects(box(lon(x), lat(y + 1), lon(x + 1), lat(y)))):
                if ndimage.binary_erosion(around_block(river_at, x, y)[cut:-cut, cut:-cut], DISK).sum() > 30:
                    todo.append((x, y))
    images = find_images(args.bbox, args.around)
    print(f"{len(todo)} blocks with wide river, {len(images)} images to choose from, {time.time() - t0:.0f} s", flush=True)
    if args.count:
        return
    cache = CACHE / f"{args.around}"
    cache.mkdir(parents=True, exist_ok=True)

    def block(at) -> str | None:
        f = cache / f"{at[0]}_{at[1]}.png"
        if f.is_file():
            return None
        try:
            got = read_block(*at, images, args.around)
        except Exception as exc:  # noqa: BLE001 - carry on; the next run picks up what is missing
            return f"{at}: {type(exc).__name__} {str(exc)[:120]}"
        Image.fromarray(got).save(f.with_suffix(".tmp"), "PNG", optimize=True)
        f.with_suffix(".tmp").replace(f)
        return None
    failed = []
    with ThreadPoolExecutor(8) as pool:
        for i, problem in enumerate(pool.map(block, todo), 1):
            failed += [problem] if problem else []
            if i % 20 == 0 or i == len(todo):
                print(f"  {i} / {len(todo)} blocks, {time.time() - t0:.0f} s", flush=True)
    if failed:
        raise SystemExit("Not finished, run again to fill in:\n" + "\n".join(failed))

    @lru_cache(maxsize=80)
    def seen_at(x: int, y: int) -> np.ndarray:
        f = cache / f"{x}_{y}.png"
        return np.asarray(Image.open(f)) if f.is_file() else np.zeros((BLOCK, BLOCK), dtype="uint8")

    def steady(x: int, y: int) -> bool:
        cx, cy = lon(x + 0.5), lat(y + 0.5)
        return any(w < cx < e and s < cy < n for w, s, e, n in STEADY)

    painted = (((x, y), paint(around_block(seen_at, x, y), around_block(river_at, x, y), steady(x, y))[MARGIN:-MARGIN, MARGIN:-MARGIN])
               for x, y in todo)
    tiles = tiles_from(painted)
    write_pmtiles(args.out, tiles, {"name": "Rivers seen by Sentinel-2", "around": str(args.around),
                                    "attribution": "Contains modified Copernicus Sentinel data"})
    print(f"wrote {args.out}: {len(tiles)} tiles, {args.out.stat().st_size / 1e6:.1f} MB, {time.time() - t0:.0f} s", flush=True)


if __name__ == "__main__":
    main()
