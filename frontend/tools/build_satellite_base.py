"""Build the satellite background of the map: a cloud-free picture of Bangladesh in one PMTiles file.

Source: Copernicus Sentinel-2 L2A true-colour images (10 m), read from the public Planetary Computer catalogue.
Licence: free, full and open; the app must show "Contains modified Copernicus Sentinel data <year>".

Three neighbouring satellite passes cover the country, 134 images in all. Neighbouring images overlap, and the colours
of all of them are balanced together so that they agree where they overlap; then the seams are blended and differences
in haze are levelled out. The whole country is kept at about 70 m per pixel and the monitored places at about 9 m, so
that the file stays small enough to ship with the app.

  python build_satellite_base.py <regions.json> <country.geojson> <work folder> <out.pmtiles> [--look]

regions.json: the answer of GET /api/v1/regions.  country.geojson: polygons of Bangladesh (e.g. the ADM3 boundaries).
--look: only a small preview of the country (work folder/country_preview.jpg), to judge the colours.
Needs: rasterio, numpy, pillow (11.3 or newer), shapely, scipy, requests, planetary-computer, pmtiles; about 2 GB of memory and of disk.
An interrupted run continues where it stopped: finished images and tiles are kept in the work folder. After changing
colours or areas, delete work folder/tiles and work folder/look.npz.
"""
from __future__ import annotations

import json
import math
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
from pathlib import Path

import numpy as np
import planetary_computer
import rasterio
import requests
from PIL import Image
from pmtiles.tile import Compression, TileType, zxy_to_tileid
from pmtiles.writer import Writer
from rasterio.enums import Resampling
from rasterio.features import rasterize
from rasterio.transform import from_bounds
from rasterio.vrt import WarpedVRT
from scipy import ndimage
from shapely import transform as reproject_shape
from shapely.geometry import shape
from shapely.ops import unary_union

STAC = "https://planetarycomputer.microsoft.com/api/stac/v1/search"
# satellite pass (relative orbit) -> dates to use, best first; a later date is used only for squares the first one lacks
PASSES = {"033": ["2026-02-17", "2026-02-12"], "133": ["2026-02-09", "2026-02-14", "2026-01-25"], "090": ["2026-02-11", "2026-01-27"]}
WORLD = 20037508.342789244
TILE = 512                     # one stored tile is 512 px wide, so level z has the detail of ordinary level z+1
COUNTRY_LEVELS = range(4, 11)  # ordinary zoom 5-11
PLACE_LEVELS = {11: (50_000, 33_000), 12: (27_000, 18_000), 13: (2_500, 1_800)}  # level -> area kept (m); 13: margin round the place
FADE_FROM, FADE_TO = 10_000, 42_000  # metres outside the border: full picture, then fading to nothing
QUALITY = 44                   # AVIF: half the size of a WebP picture that looks the same
PULL = 2.0                     # how strongly every image is pulled towards the common tones of the land
LEVEL = 0.85                   # how far local haze and colour differences are levelled out (0 not at all, 1 fully)
WANT_DARK, WANT_MIDDLE = (16, 21, 17), (57, 66, 47)  # the look of the land: quiet winter green under the map's own colours
STEP = 8                       # the blending weights are kept on a grid this much coarser than the country picture
CELL = 160                     # haze is measured in squares of this many country pixels (about 11 km)


def mercator(lon, lat):
    return WORLD * np.asarray(lon) / 180, WORLD / np.pi * np.log(np.tan(np.pi / 4 + np.radians(np.asarray(lat)) / 2))


def tile_bounds(z: int, x: int, y: int) -> tuple[float, float, float, float]:
    size = 2 * WORLD / 2 ** z
    return -WORLD + x * size, WORLD - (y + 1) * size, -WORLD + (x + 1) * size, WORLD - y * size


def find_scenes(cache: Path) -> list[dict]:
    if cache.is_file():
        return json.loads(cache.read_text())
    out: list[dict] = []
    for orbit, dates in PASSES.items():
        have: set[str] = set()
        for day in dates:
            body = {"collections": ["sentinel-2-l2a"], "bbox": [87.7, 20.3, 93.0, 26.9], "limit": 250,
                    "datetime": f"{day}T00:00:00Z/{day}T23:59:59Z", "query": {"eo:cloud_cover": {"lt": 25}}}
            found: dict[tuple[str, str], dict] = {}
            for item in requests.post(STAC, json=body, timeout=60).json()["features"]:
                p = item["properties"]
                if f"_R{orbit}_" not in item["id"] or p["s2:mgrs_tile"] in have:
                    continue
                # one square can come as two halves (the satellite's recording was cut there): keep both
                key = (p["s2:mgrs_tile"], p["s2:datastrip_id"][:60])
                if key not in found or item["id"] > found[key]["id"]:
                    found[key] = {"id": item["id"], "orbit": orbit, "tile": key[0], "bbox": item["bbox"], "href": item["assets"]["visual"]["href"]}
            have.update(tile for tile, _ in found)
            out += found.values()
            print(orbit, day, len(found), "images", flush=True)
    cache.write_text(json.dumps(out))
    return out


def read_scene(scene: dict, bounds, width: int, height: int) -> tuple[int, int, np.ndarray] | None:
    """(row, column, RGB) of one image on the wanted grid (0 = no data), or None when it does not touch the area."""
    (w, e), (s, n) = mercator([scene["bbox"][0], scene["bbox"][2]], [scene["bbox"][1], scene["bbox"][3]])
    px, py = (bounds[2] - bounds[0]) / width, (bounds[3] - bounds[1]) / height
    c0, c1 = max(0, int((w - bounds[0]) / px) - 2), min(width, int((e - bounds[0]) / px) + 3)
    r0, r1 = max(0, int((bounds[3] - n) / py) - 2), min(height, int((bounds[3] - s) / py) + 3)
    if c1 <= c0 or r1 <= r0:
        return None
    part = (bounds[0] + c0 * px, bounds[3] - r1 * py, bounds[0] + c1 * px, bounds[3] - r0 * py)
    # the images hold smaller copies of themselves (20, 40, 80 m): read the coarsest one that is still finer than the grid
    ground = px * math.cos(math.radians((scene["bbox"][1] + scene["bbox"][3]) / 2))
    copy = {"overview_level": int(math.log2(ground / 10)) - 1} if ground >= 20 else {}
    for attempt in range(5):
        try:
            with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_MULTIRANGE="YES", GDAL_HTTP_MERGE_CONSECUTIVE_RANGES="YES",
                              GDAL_CACHEMAX=64, GDAL_HTTP_TIMEOUT="60", GDAL_HTTP_MAX_RETRY="3", GDAL_HTTP_RETRY_DELAY="2"):
                with rasterio.open(planetary_computer.sign(scene["href"]), **copy) as src:
                    with WarpedVRT(src, crs="EPSG:3857", transform=from_bounds(*part, c1 - c0, r1 - r0), width=c1 - c0, height=r1 - r0,
                                   resampling=Resampling.cubic, src_nodata=0, nodata=0) as vrt:
                        return r0, c0, vrt.read()
        except Exception as exc:  # noqa: BLE001 - a network read; try again
            print("   retry", scene["id"][:44], type(exc).__name__, flush=True)
            time.sleep(4 * (attempt + 1))
    raise RuntimeError(f"cannot read {scene['id']}")


def balance(scenes: list[dict], parts: list[np.ndarray], inland: np.ndarray) -> np.ndarray:
    """Per image and colour: gain, shift, and a slope from west to east and from north to south.

    They are chosen for all images at once so that overlapping images agree. The slopes take out the change of haze from
    one side of the satellite's view to the other. Overlaps alone would let the colours drift across the country, so the
    land inside every image is also pulled, gently, towards one common dark point and one common middle tone.
    """
    n = len(scenes)
    grounds = []
    for s, p in zip(scenes, parts):
        thin = np.asarray(p[:, ::STEP, ::STEP]).astype(np.float32)
        r, c = s["row"] // STEP, s["col"] // STEP
        here = np.zeros(thin.shape[1:], bool)
        h, w = min(thin.shape[1], inland.shape[0] - r), min(thin.shape[2], inland.shape[1] - c)
        here[:h, :w] = inland[r:r + h, c:c + w]
        here &= thin.any(axis=0) & (thin.mean(axis=0) < 170)  # not bare sand
        grounds.append((int(here.sum()), np.percentile(thin[:, here], [4, 50], axis=1)) if here.sum() > 400 else None)
    common = np.median([g[1] for g in grounds if g], axis=0)  # [dark, middle] x RGB

    # tones of the same ground in two images: three brightness levels in up to nine parts of every overlap
    links = []  # image i, image j, position in i (u, v), position in j, tones in i [3 x RGB], tones in j, weight
    for i in range(n):
        ri, ci, hi, wi = scenes[i]["row"], scenes[i]["col"], *parts[i].shape[1:]
        for j in range(i + 1, n):
            rj, cj, hj, wj = scenes[j]["row"], scenes[j]["col"], *parts[j].shape[1:]
            r0, r1, c0, c1 = max(ri, rj), min(ri + hi, rj + hj), max(ci, cj), min(ci + wi, cj + wj)
            if r1 - r0 < 24 or c1 - c0 < 24:
                continue
            a = np.asarray(parts[i][:, r0 - ri:r1 - ri:4, c0 - ci:c1 - ci:4])
            b = np.asarray(parts[j][:, r0 - rj:r1 - rj:4, c0 - cj:c1 - cj:4])
            both = a.any(axis=0) & b.any(axis=0)
            if both.sum() < 200:
                continue
            down, across = both.shape
            for rows in np.array_split(np.arange(down), 3):
                for cols in np.array_split(np.arange(across), 3):
                    window = np.s_[rows[0]:rows[-1] + 1, cols[0]:cols[-1] + 1]
                    ok = both[window]
                    if ok.sum() < 60:
                        continue
                    y, x = r0 + 4 * rows.mean(), c0 + 4 * cols.mean()
                    links.append((i, j, (2 * (x - ci) / wi - 1, 2 * (y - ri) / hi - 1), (2 * (x - cj) / wj - 1, 2 * (y - rj) / hj - 1),
                                  np.percentile(a[(slice(None), *window)][:, ok], [15, 50, 85], axis=1),
                                  np.percentile(b[(slice(None), *window)][:, ok], [15, 50, 85], axis=1), min(1.0, math.sqrt(ok.sum() / 1500))))
    out = np.zeros((n, 3, 4))
    for c in range(3):
        matrix = np.zeros((3 * len(links) + 6 * n, 4 * n), np.float32)
        rhs = np.zeros(len(matrix), np.float32)
        line = 0
        for i, j, (ui, vi), (uj, vj), ta, tb, weight in links:
            for k in range(3):
                matrix[line, 4 * i:4 * i + 4] = np.array([ta[k][c] / 100, 1, ui, vi]) * weight
                matrix[line, 4 * j:4 * j + 4] = -np.array([tb[k][c] / 100, 1, uj, vj]) * weight
                line += 1
        for i in range(n):  # stay near the original colours
            for k, (target, weight) in enumerate([(1, 0.9), (0, 0.05), (0, 0.8), (0, 0.8)]):
                matrix[line, 4 * i + k], rhs[line] = weight, target * weight
                line += 1
            if grounds[i]:
                count, tones = grounds[i]
                weight = PULL * min(1.0, count / 6000) ** 0.5
                for k in range(2):
                    matrix[line, 4 * i], matrix[line, 4 * i + 1], rhs[line] = tones[k][c] / 100 * weight, weight, common[k][c] / 100 * weight
                    line += 1
        solved = np.linalg.lstsq(matrix[:line].T @ matrix[:line], matrix[:line].T @ rhs[:line], rcond=None)[0].reshape(n, 4)
        out[:, c] = solved * [1, 100, 100, 100]
        step = [abs(ta[1][c] - tb[1][c]) for *_, ta, tb, _ in links]
        left = [abs(ta[1][c] * out[i, c, 0] + out[i, c, 1:] @ (1, *pi) - tb[1][c] * out[j, c, 0] - out[j, c, 1:] @ (1, *pj)) for i, j, pi, pj, ta, tb, _ in links]
        print("colour", "RGB"[c], "shared areas", len(links), "mean step", round(float(np.mean(step)), 1), "->", round(float(np.mean(left)), 1),
              "gains", out[:, c, 0].min().round(2), "to", out[:, c, 0].max().round(2), flush=True)
    return out


def edge_weight(part: np.ndarray) -> np.ndarray:
    """How much an image counts: nothing at its own edge, fully about 8 km inside."""
    seen = ndimage.binary_closing(np.asarray(part[:, ::STEP, ::STEP]).any(axis=0), iterations=2)
    inside = ndimage.distance_transform_edt(np.pad(seen, 1))[1:-1, 1:-1]
    return np.clip(inside / 14, 0, 1).astype(np.float32) ** 1.5


def finer_weight(weight: np.ndarray, rows: np.ndarray, cols: np.ndarray, mode: str) -> np.ndarray:
    yy, xx = np.meshgrid(rows, cols, indexing="ij")
    return ndimage.map_coordinates(weight, [yy, xx], order=1, mode=mode)


class Country:
    """The grid of the country picture, the satellite images on it, and the look they share."""

    def __init__(self, outline: dict, work: Path) -> None:
        self.work = work
        self.pool = ThreadPoolExecutor(6)
        self.level = max(COUNTRY_LEVELS)
        (west, east), (south, north) = mercator([87.75, 92.95], [20.35, 26.85])
        size = 2 * WORLD / 2 ** self.level
        self.x0, x1 = int((west + WORLD) // size), int((east + WORLD) // size) + 1
        self.y0, y1 = int((WORLD - north) // size), int((WORLD - south) // size) + 1
        self.bounds = (-WORLD + self.x0 * size, WORLD - y1 * size, -WORLD + x1 * size, WORLD - self.y0 * size)
        self.width, self.height = (x1 - self.x0) * TILE, (y1 - self.y0) * TILE
        self.px = size / TILE  # map metres per pixel

        (work / "scenes").mkdir(parents=True, exist_ok=True)
        (work / "tiles").mkdir(exist_ok=True)
        found = find_scenes(work / "scene_list.json")
        self.scenes = [s for s in self.pool.map(self._fetch, found) if s]
        self.parts = [np.load(work / "scenes" / f"{s['id']}.npy", mmap_mode="r") for s in self.scenes]
        self.weights = [edge_weight(p) for p in self.parts]
        print(len(self.scenes), "images on a picture of", self.width, "x", self.height, "pixels", flush=True)

        # where the picture is shown: Bangladesh, its river mouths and a soft edge
        shape_small = (self.height // STEP, self.width // STEP)
        land = unary_union([shape(f["geometry"]).buffer(0) for f in outline["features"]]).simplify(0.002)
        land = reproject_shape(land, lambda p: np.column_stack(mercator(p[:, 0], p[:, 1])))
        self.inland = rasterize([(land, 1)], out_shape=shape_small, transform=from_bounds(*self.bounds, *shape_small[::-1])) > 0
        ground = self.px * STEP * math.cos(math.radians(23.7))  # metres per cell of the coarse grid
        self.away = ndimage.distance_transform_edt(~self.inland) * ground

        def filled(reach: float) -> np.ndarray:
            """The country with every inlet filled that is narrower than twice `reach` (metres)."""
            return ndimage.distance_transform_edt(self.away < reach) * ground > reach

        # The river mouths belong to the picture: fill the bay between the coast of Noakhali and that of Chattogram.
        # Tripura, which reaches between two parts of the country, would otherwise leave a hole.
        bay = filled(70_000)
        bay[:int((self.bounds[3] - mercator(0, 22.9)[1]) / self.px / STEP)] = False
        area = self.inland | bay | filled(52_000)
        shown = np.clip((FADE_TO - ndimage.distance_transform_edt(~area) * ground) / (FADE_TO - FADE_FROM), 0, 1).astype(np.float32)
        self.alpha = shown * shown * (3 - 2 * shown)

    def _fetch(self, scene: dict) -> dict | None:
        saved = self.work / "scenes" / f"{scene['id']}.npz"
        if not saved.is_file():
            got = read_scene(scene, self.bounds, self.width, self.height)
            if got is None or not got[2].any():
                return None
            np.save(saved.with_suffix(".npy"), got[2])
            np.savez(saved, row=got[0], col=got[1])
        place = np.load(saved)
        return {**scene, "row": int(place["row"]), "col": int(place["col"])}

    def grid(self, b, w: int, h: int, cell: int) -> list[np.ndarray]:
        """Rows and columns of a w x h picture of the area b, counted in cells of `cell` country pixels."""
        xs = ((b[0] + (np.arange(w) + 0.5) * (b[2] - b[0]) / w) - self.bounds[0]) / self.px / cell - 0.5
        ys = (self.bounds[3] - (b[3] - (np.arange(h) + 0.5) * (b[3] - b[1]) / h)) / self.px / cell - 0.5
        return np.meshgrid(ys, xs, indexing="ij")

    def mix(self, pieces, w: int, h: int, b) -> np.ndarray:
        """Blend pieces (image number, row, column, RGB, weight) on one w x h grid of the area b. The result is 16-bit with
        room below black and above white (see to_grey), so that nothing is lost before the last step."""
        total = np.zeros((h, w), np.float32)
        mixed = np.zeros((3, h, w), np.float32)
        for i, row, col, rgb, weight in pieces:
            s, (_, down, across) = self.scenes[i], self.parts[i].shape
            weight = np.where(rgb.any(axis=0), weight + 1e-3, 0).astype(np.float32)
            window = np.s_[row:row + rgb.shape[1], col:col + rgb.shape[2]]
            total[window] += weight
            # position inside the image, from -1 to 1
            x = b[0] + (np.arange(col, col + rgb.shape[2]) + 0.5) * (b[2] - b[0]) / w
            y = b[3] - (np.arange(row, row + rgb.shape[1]) + 0.5) * (b[3] - b[1]) / h
            u = ((x - self.bounds[0]) / self.px - s["col"]) / across * 2 - 1
            v = ((self.bounds[3] - y) / self.px - s["row"]) / down * 2 - 1
            for c in range(3):
                gain, shift, east, south = self.colours[i, c]
                ramp = (shift + east * u[None, :] + south * v[:, None]).astype(np.float32)
                mixed[c][window] += (rgb[c].astype(np.float32) * float(gain) + ramp) * weight
        ok = total > 0
        for c in range(3):
            mixed[c][ok] /= total[ok]
        return np.where(ok, np.clip((mixed + 60) * 32, 1, 65535), 0).astype(np.uint16)

    def mosaic(self, every: int) -> np.ndarray:
        """All images as one picture; `every` = 6 makes a small one from every sixth pixel."""
        wide, high = self.width // every, self.height // every
        rgb = np.zeros((3, high, wide), np.uint16)
        rows = 512 if every == 1 else 224
        for top in range(0, high, rows):  # strip by strip, to keep memory low
            b = (self.bounds[0], self.bounds[3] - (top + rows) * every * self.px, self.bounds[2], self.bounds[3] - top * every * self.px)
            pieces = []
            for i, (s, p) in enumerate(zip(self.scenes, self.parts)):
                r0, r1 = max(top, -(-s["row"] // every)), min(top + rows, (s["row"] + p.shape[1]) // every)
                c0, c1 = -(-s["col"] // every), (s["col"] + p.shape[2]) // every
                if r1 <= r0:
                    continue
                down, across = np.arange(r0, r1) * every - s["row"], np.arange(c0, c1) * every - s["col"]
                inner = np.asarray(p[:, down[0]:down[-1] + 1:every, across[0]:across[-1] + 1:every])
                pieces.append((i, r0 - top, c0, inner, finer_weight(self.weights[i], down / STEP, across / STEP, "nearest")))
            rgb[:, top:top + rows] = self.mix(pieces, wide, rows, b)[:, :high - top]
        return rgb

    def measure_haze(self, rgb: np.ndarray, every: int) -> None:
        """The air is not equally clear everywhere: find the dark point and the middle tone of the land around every spot."""
        rows, cols = self.height // CELL, self.width // CELL
        k = CELL // STEP
        dark, middle = (np.full((3, rows, cols), np.nan, np.float32) for _ in range(2))
        share = np.zeros((rows, cols), np.float32)
        samples = np.arange(k) * STEP + STEP // 2
        for r in range(rows):
            for c in range(cols):
                stored = rgb[np.ix_(range(3), (r * CELL + samples) // every, (c * CELL + samples) // every)]
                window = to_grey(stored)
                near = self.away[r * k:(r + 1) * k, c * k:(c + 1) * k] < 40_000
                ok = near & stored.any(axis=0) & (window.mean(axis=0) < 165)  # bare sand and cloud say nothing about haze
                share[r, c] = ok.mean()
                if share[r, c] > 0.25:
                    dark[:, r, c], middle[:, r, c] = np.percentile(window[:, ok], [4, 50], axis=1)
        measured = np.isfinite(dark[0])

        def level_out(field: np.ndarray) -> np.ndarray:
            """Averages over about 40 km; far from any measured land (the open sea) a wider average takes over."""
            out = []
            count = np.where(measured, share, 0)
            near_n, wide_n = ndimage.gaussian_filter(count, 3.6), ndimage.gaussian_filter(count, 16)
            trust = np.clip(near_n / 0.12, 0, 1)
            for c in range(3):
                total = np.where(measured, field[c], 0) * share
                close = ndimage.gaussian_filter(total, 3.6) / np.maximum(near_n, 1e-4)
                wide = ndimage.gaussian_filter(total, 16) / np.maximum(wide_n, 1e-6)
                usual = np.nanmedian(field[c])
                out.append(usual * (1 - LEVEL) + (close * trust + wide * (1 - trust)) * LEVEL)
            return np.stack(out)

        self.dark, self.middle = level_out(dark), level_out(middle)

    def finish(self, picture: np.ndarray, b) -> np.ndarray:
        """Haze off, one common look, and a soft shoulder so that bright sand keeps its form."""
        at = self.grid(b, picture.shape[2], picture.shape[1], CELL)
        low, mid = (np.stack([ndimage.map_coordinates(f[c], at, order=1, mode="nearest") for c in range(3)]) for f in (self.dark, self.middle))
        want_dark, want_middle = (np.array(v, np.float32)[:, None, None] for v in (WANT_DARK, WANT_MIDDLE))
        x = np.maximum((to_grey(picture) - low) * np.clip((want_middle - want_dark) / np.maximum(mid - low, 6), 0.4, 3.2) + want_dark, 0)
        x = np.where(x > 150, 150 + 105 * (1 - np.exp(-(x - 150) / 105)), x)
        x = np.clip(x / 255, 0, 1) ** 0.92
        grey = x.mean(axis=0, keepdims=True)
        x = np.clip(grey + (x - grey) * 1.18, 0.004, 1)
        x[1] = np.maximum(x[1], x[2] * 0.66)  # deep clear water: blue-green, not violet
        x[0] = np.where(x[2] > x[1], np.minimum(x[0], x[1]), x[0])
        return (x * 255 + 0.5).astype(np.uint8) * picture.any(axis=0)

    def finish_all(self, rgb: np.ndarray, every: int) -> np.ndarray:
        done = np.zeros(rgb.shape, np.uint8)
        for top in range(0, rgb.shape[1], 512):
            rows = min(512, rgb.shape[1] - top)
            b = (self.bounds[0], self.bounds[3] - (top + rows) * every * self.px, self.bounds[2], self.bounds[3] - top * every * self.px)
            done[:, top:top + rows] = self.finish(rgb[:, top:top + rows], b)
        return done

    def save_previews(self, picture: np.ndarray) -> None:
        """country_preview.jpg to look at; country_patch.webp with its soft edge, for the globe."""
        shown = np.moveaxis(picture, 0, 2).astype(np.float32)
        seen = ndimage.zoom(self.alpha, (shown.shape[0] / self.alpha.shape[0], shown.shape[1] / self.alpha.shape[1]), order=1)[..., None]
        Image.fromarray((shown * seen + np.array([4, 16, 15]) * (1 - seen)).astype(np.uint8)).save(self.work / "country_preview.jpg", quality=88)
        Image.fromarray(np.dstack([shown, seen * 255]).astype(np.uint8), "RGBA").save(self.work / "country_patch.webp", quality=76, method=6, alpha_quality=70)
        west, east = (x / WORLD * 180 for x in (self.bounds[0], self.bounds[2]))
        south, north = (math.degrees(2 * math.atan(math.exp(y / WORLD * math.pi)) - math.pi / 2) for y in (self.bounds[1], self.bounds[3]))
        print("country_patch.webp (Web Mercator): longitude", west, "to", east, "latitude", south, "to", north, flush=True)

    # ---- tiles

    def tile_file(self, level: int, x: int, y: int) -> Path:
        return self.work / "tiles" / f"{level}_{x}_{y}.avif"

    def keep(self, level: int, x: int, y: int, picture: np.ndarray, alpha: np.ndarray | None = None) -> None:
        alpha = np.where(picture.any(axis=0), 1.0 if alpha is None else alpha, 0)
        buf = BytesIO()
        if alpha.max() >= 0.02:  # otherwise an empty file: this tile was made, and there is nothing on it
            layers = np.moveaxis(picture, 0, 2)
            if alpha.min() <= 0.995:
                layers = np.dstack([layers, (alpha * 255 + 0.5).astype(np.uint8)])
            Image.fromarray(layers).save(buf, "AVIF", quality=QUALITY, speed=4)
        self.tile_file(level, x, y).write_bytes(buf.getvalue())

    def country_tiles(self, picture: np.ndarray) -> None:
        """The country levels, each half the size of the one before."""
        level, px0, py0 = self.level, self.x0, self.y0
        image = Image.fromarray(np.moveaxis(picture, 0, 2))
        while True:
            cols, rows = image.width // TILE, image.height // TILE
            pixels = np.asarray(image)
            for r in range(rows):
                for c in range(cols):
                    part = np.moveaxis(pixels[r * TILE:(r + 1) * TILE, c * TILE:(c + 1) * TILE], 2, 0)
                    at = self.grid(tile_bounds(level, px0 + c, py0 + r), TILE, TILE, STEP)
                    self.keep(level, px0 + c, py0 + r, part, ndimage.map_coordinates(self.alpha, at, order=1, mode="constant"))
            print("level", level, "done", flush=True)
            if level == min(COUNTRY_LEVELS):
                return
            # line the next picture up with whole tiles of the coarser level
            nx0, ny0 = px0 // 2, py0 // 2
            nx1, ny1 = (px0 + cols + 1) // 2, (py0 + rows + 1) // 2
            sheet = Image.new("RGB", ((nx1 - nx0) * 2 * TILE, (ny1 - ny0) * 2 * TILE))
            sheet.paste(image, ((px0 - 2 * nx0) * TILE, (py0 - 2 * ny0) * TILE))
            image = sheet.resize((sheet.width // 2, sheet.height // 2), Image.Resampling.BOX)
            px0, py0, level = nx0, ny0, level - 1

    def read_block(self, b, side: int) -> np.ndarray:
        """A square of the map in full detail, from every image that covers it, with the country picture's colours and seams."""
        near = []
        for i, s in enumerate(self.scenes):
            weight = self.weights[i]
            cols = ((b[0] + (np.arange(side) + 0.5) * (b[2] - b[0]) / side - self.bounds[0]) / self.px - s["col"]) / STEP
            rows = ((self.bounds[3] - b[3] + (np.arange(side) + 0.5) * (b[3] - b[1]) / side) / self.px - s["row"]) / STEP
            if cols[-1] < 0 or rows[-1] < 0 or cols[0] > weight.shape[1] or rows[0] > weight.shape[0]:
                continue
            here = finer_weight(weight, rows, cols, "constant")
            if here.max() > 0.02:
                near.append((i, here))
        got = list(self.pool.map(lambda item: read_scene(self.scenes[item[0]], b, side, side), near))
        pieces = [(i, r, c, rgb, here[r:r + rgb.shape[1], c:c + rgb.shape[2]]) for (i, here), found in zip(near, got) if found for r, c, rgb in [found]]
        return self.mix(pieces, side, side, b)

    def place_tiles(self, regions: list[dict]) -> None:
        """The monitored places in full detail."""
        started = time.time()
        for level, (across, down) in PLACE_LEVELS.items():
            blocks: dict[tuple[int, int], set[tuple[int, int]]] = {}  # 4x4 tiles at once: fewer, larger network reads
            size = 2 * WORLD / 2 ** level
            for region in regions:
                w, s, e, n = region["bbox"]
                (mw, me), (ms, mn) = mercator([w, e], [s, n])
                stretch = 1 / math.cos(math.radians((s + n) / 2))
                margin = level == max(PLACE_LEVELS)  # the finest level: the place itself and a margin around it
                half_w = max((me - mw) / 2 + (across * stretch if margin else 1500), 0 if margin else across / 2 * stretch)
                half_h = max((mn - ms) / 2 + (down * stretch if margin else 1500), 0 if margin else down / 2 * stretch)
                cx, cy = (mw + me) / 2, (ms + mn) / 2
                for x in range(int((cx - half_w + WORLD) // size), int((cx + half_w + WORLD) // size) + 1):
                    for y in range(int((WORLD - cy - half_h) // size), int((WORLD - cy + half_h) // size) + 1):
                        blocks.setdefault((x // 4, y // 4), set()).add((x, y))
            todo = {k: v for k, v in blocks.items() if not all(self.tile_file(level, x, y).is_file() for x, y in v)}
            print("level", level, "has", len(blocks), "blocks,", len(todo), "to make", flush=True)
            for (bx, by), members in sorted(todo.items()):
                low, high = tile_bounds(level, bx * 4, by * 4 + 3), tile_bounds(level, bx * 4 + 3, by * 4)
                b = (low[0], low[1], high[2], high[3])
                block = self.finish(self.read_block(b, 4 * TILE), b)
                for x, y in members:
                    r, c = y - by * 4, x - bx * 4
                    self.keep(level, x, y, block[:, r * TILE:(r + 1) * TILE, c * TILE:(c + 1) * TILE])
            print("level", level, "done", round(time.time() - started), "s", flush=True)

    def pack(self, out: Path) -> None:
        tiles = {}
        size: dict[int, int] = {}
        for file in (self.work / "tiles").glob("*.avif"):
            level, x, y = map(int, file.stem.split("_"))
            if file.stat().st_size:
                tiles[zxy_to_tileid(level, x, y)] = file
                size[level] = size.get(level, 0) + file.stat().st_size
        out.parent.mkdir(parents=True, exist_ok=True)
        with open(out, "wb") as f:
            writer = Writer(f)
            for key in sorted(tiles):
                writer.write_tile(key, tiles[key].read_bytes())
            writer.finalize({"tile_type": TileType.AVIF, "tile_compression": Compression.NONE,
                             "min_lon_e7": int(87.75e7), "min_lat_e7": int(20.35e7), "max_lon_e7": int(92.95e7), "max_lat_e7": int(26.85e7),
                             "center_zoom": 6, "center_lon_e7": int(90.35e7), "center_lat_e7": int(23.7e7)},
                            {"name": "HydroLens satellite background", "attribution": "Contains modified Copernicus Sentinel data 2026",
                             "dates": {k: v[0] for k, v in PASSES.items()}, "tile_pixels": TILE})
        print("wrote", out, round(out.stat().st_size / 1e6, 1), "MB,", len(tiles), "tiles; KB per level", {k: v // 1024 for k, v in sorted(size.items())}, flush=True)


def to_grey(stored: np.ndarray) -> np.ndarray:
    """Back from the 16-bit form of Country.mix to grey levels (0 = black, 255 = white, more on both sides)."""
    return stored.astype(np.float32) / 32 - 60


def main() -> None:
    regions, outline = (json.loads(Path(p).read_text(encoding="utf-8")) for p in sys.argv[1:3])
    work, out = Path(sys.argv[3]), Path(sys.argv[4])
    look = work / "look.npz"
    country = Country(outline, work)

    if look.is_file() and "--look" not in sys.argv:
        saved = np.load(look)
        country.colours, country.dark, country.middle = saved["colours"], saved["dark"], saved["middle"]
    else:
        every = 6 if "--look" in sys.argv else 1
        country.colours = balance(country.scenes, country.parts, country.inland)
        rgb = country.mosaic(every)
        country.measure_haze(rgb, every)
        picture = country.finish_all(rgb, every)
        del rgb
        country.save_previews(picture[:, ::6 // every, ::6 // every])
        if every > 1:
            return
        country.country_tiles(picture)
        np.savez(look, colours=country.colours, dark=country.dark, middle=country.middle)
        del picture
    country.place_tiles(regions)
    country.pack(out)


if __name__ == "__main__":
    main()
