"""Makes the three files in frontend/src/assets/globe from Natural Earth (public domain) and our own satellite picture.

  python build_globe_assets.py <folder with ne_*.geojson> <country_patch.webp> <output folder>

earth.webp       land, mountains, ice and sea depth as one scale of grey steps, on a map whose middle is Bangladesh
rivers.json      the rivers that meet in Bangladesh, each drawn from its source to its end
bangladesh.webp  the satellite picture of the country, smaller
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter
from rasterio.features import rasterize
from rasterio.transform import from_origin
from shapely.geometry import LineString, shape

NE, PATCH, OUT = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
OUT.mkdir(parents=True, exist_ok=True)

# ---------------------------------------------------------------- earth.webp
# These four numbers are repeated in src/components/globe/scene/createGlobe.ts (EARTH_MAP)
MIDDLE = (23.75, 90.3)  # latitude, longitude
REACH = 112.0  # degrees from the middle to the edge of the map
POWER = 0.6  # below 1: more room for what is near Bangladesh
SIZE = 1024

STEP = 0.05  # degrees per pixel of the working rasters
W, H = int(360 / STEP), int(180 / STEP)
GRID = from_origin(-180, 90, STEP, STEP)


def features(name):
    with open(NE / f"{name}.geojson", encoding="utf8") as f:
        return json.load(f)["features"]


def raster(shapes):
    shapes = [s for s in shapes if s is not None and not s.is_empty]
    return rasterize([(s, 1) for s in shapes], out_shape=(H, W), transform=GRID, all_touched=False, dtype="uint8").astype(bool)


def shapes_of(name, keep=lambda p: True):
    out = []
    for f in features(name):
        if f["geometry"] and keep({k.lower(): v for k, v in f["properties"].items()}):
            out.append(shape(f["geometry"]))
    return out


# one scale from the deep sea to the ice; the coast is the step from 0.40 to 0.60
level = np.full((H, W), 0.40, np.float32)
for name, value in [("K_200", 0.30), ("J_1000", 0.20), ("I_2000", 0.10), ("H_3000", 0.0)]:
    level[raster(shapes_of(f"ne_10m_bathymetry_{name}"))] = value
land = raster(shapes_of("ne_50m_land"))
high = raster(
    shapes_of(
        "ne_10m_geography_regions_polys",
        lambda p: p["featurecla"] == "Range/mtn" or p.get("name") in ("PLATEAU OF TIBET", "YUNGUI PLATEAU", "SHAN PLATEAU", "Loess Plateau", "ALTIPLANO"),
    )
)
ice = raster([s.buffer(0.03) for s in shapes_of("ne_10m_glaciated_areas")])
lakes = raster(shapes_of("ne_50m_lakes"))
level[land] = 0.60
level[land & high] = 0.80
level[land & ice] = 1.0
level[lakes] = 0.40


def direction(lat, lon):
    lat, lon = np.radians(lat), np.radians(lon)
    return np.stack([np.cos(lat) * np.sin(lon), np.sin(lat), np.cos(lat) * np.cos(lon)], -1)


m_lat, m_lon = np.radians(MIDDLE)
up = direction(*MIDDLE)
east = np.array([np.cos(m_lon), 0, -np.sin(m_lon)])
north = np.cross(up, east)

total = np.zeros((SIZE, SIZE), np.float32)
SUB = 3
for sy in range(SUB):
    for sx in range(SUB):
        x = ((np.arange(SIZE) + (sx + 0.5) / SUB) / SIZE * 2 - 1)[None, :].repeat(SIZE, 0)
        y = (1 - (np.arange(SIZE) + (sy + 0.5) / SUB) / SIZE * 2)[:, None].repeat(SIZE, 1)
        r = np.hypot(x, y)
        away = np.radians(REACH) * np.minimum(r, 1.0) ** (1 / POWER)
        side = np.where(r[..., None] > 0, np.stack([x, y], -1) / np.maximum(r, 1e-9)[..., None], 0)
        p = np.cos(away)[..., None] * up + np.sin(away)[..., None] * (side[..., :1] * east + side[..., 1:] * north)
        lat = np.degrees(np.arcsin(np.clip(p[..., 1], -1, 1)))
        lon = np.degrees(np.arctan2(p[..., 0], p[..., 2]))
        row = np.clip(((90 - lat) / STEP).astype(int), 0, H - 1)
        col = np.clip(((lon + 180) / STEP).astype(int), 0, W - 1)
        total += np.where(r <= 1.0, level[row, col], 0)
grey = np.round(total / SUB**2 * 255).astype(np.uint8)
picture = Image.fromarray(grey, "L")
for quality in (72, 64, 56, 48, 40, 32):
    picture.save(OUT / "earth.webp", quality=quality, method=6)
    if (OUT / "earth.webp").stat().st_size <= 60_000:
        break
print("earth.webp", (OUT / "earth.webp").stat().st_size, "bytes, quality", quality)

# ---------------------------------------------------------------- rivers.json
lines = features("ne_10m_rivers_lake_centerlines")


def piece(number, part=0, turn=False):
    """One line of the file. `turn`: it is stored from the mouth to the source."""
    g = lines[number]["geometry"]
    points = [g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]
    points = [(p[0], p[1]) for p in points[part]]
    return points[::-1] if turn else points


# Natural Earth counts the last 150 km as sea. This reach was read from our own Sentinel-2 picture (country_patch.webp):
# the Padma from Shariatpur to Chandpur, then the lower Meghna and the channel east of Hatiya.
MOUTH = [(90.33, 23.45), (90.39, 23.42), (90.41, 23.36), (90.45, 23.345), (90.52, 23.345), (90.6, 23.34), (90.64, 23.29), (90.63, 23.2),
         (90.625, 23.1), (90.62, 23.0), (90.63, 22.91), (90.67, 22.82), (90.71, 22.72), (90.78, 22.64), (90.88, 22.59), (90.99, 22.54),
         (91.09, 22.47), (91.18, 22.37), (91.27, 22.24), (91.34, 22.08), (91.38, 21.9), (91.4, 21.7), (91.41, 21.45)]
MEGHNA_END = [(90.59, 23.55), (90.585, 23.45), (90.595, 23.37), (90.6, 23.34)]

number_of = {}
for i, f in enumerate(lines):
    number_of.setdefault(f["properties"].get("rivernum"), []).append(i)

RIVERS = [
    # id, rank (1 = one of the rivers that make the delta), pieces, joins
    ("brahmaputra", 1, [piece(477), piece(651), piece(708), piece(754, 0), MOUTH], None),
    ("ganges", 1, [piece(799, 0), piece(799, 4)], "brahmaputra"),
    ("meghna", 1, [piece(172, 0), piece(171), piece(172, 1), MEGHNA_END], "brahmaputra"),
    ("teesta", 1, [piece(773)], "brahmaputra"),
    ("yamuna", 2, [piece(463, 0), piece(463, 2)], "ganges"),
    ("chambal", 3, [piece(598, 2), piece(597, 1), piece(598, 1), piece(597, 0), piece(598, 0)], "yamuna"),
    ("ghaghara", 2, [piece(678)], "ganges"),
    ("gandak", 2, [piece(173)], "ganges"),
    ("koshi", 2, [piece(693)], "ganges"),
    ("son", 3, [piece(115)], "ganges"),
    ("lohit", 3, [piece(1248), piece(1313)], "brahmaputra"),
    ("subansiri", 3, [piece(130, 0, turn=True)], "brahmaputra"),
    ("manas", 3, [piece(714)], "brahmaputra"),
]


def km(a, b):
    lat = np.radians((a[1] + b[1]) / 2)
    return float(np.hypot((a[0] - b[0]) * np.cos(lat), a[1] - b[1]) * 111.2)


paths = {}
for name, rank, pieces, joins in RIVERS:
    path = []
    for part in pieces:
        if path:
            gap = km(path[-1], part[0])
            assert gap < 12, (name, "gap", gap, path[-1], part[0])
        path += part[1:] if path and km(path[-1], part[0]) < 0.5 else part
    paths[name] = path


def simplify(path):
    """Fine inside Bangladesh, coarser outside."""
    out = []
    run, inside = [path[0]], None
    for p in path[1:]:
        here = 87.6 < p[0] < 92.8 and 20.5 < p[1] < 26.8
        if inside is None:
            inside = here
        run.append(p)
        if here != inside:
            out += list(LineString(run).simplify(0.008 if inside else 0.03).coords)[:-1]
            run, inside = [p], here
    if len(run) > 1:
        out += list(LineString(run).simplify(0.008 if inside else 0.03).coords)
    return out


short = {name: simplify(path) for name, path in paths.items()}
data = []
for name, rank, _, joins in RIVERS:
    path = short[name]
    at = None
    if joins:
        main = short[joins]
        gaps = [km(path[-1], q) for q in main]
        at = int(np.argmin(gaps))
        # end exactly on the river it joins
        if gaps[at] > 0.5:
            path = path + [main[at]]
        else:
            path[-1] = main[at]
        print(f"  {name} joins {joins} at {main[at]} after a step of {gaps[at]:.1f} km")
        assert gaps[at] < 40, name
    flat, last = [], (0, 0)
    for lon, lat in path:
        now = (round(lon * 1000), round(lat * 1000))
        flat += [now[0] - last[0], now[1] - last[1]]
        last = now
    length = sum(km(a, b) for a, b in zip(path, path[1:]))
    print(f"  {name}: {len(path)} points, {length:.0f} km")
    data.append({"id": name, "rank": rank, "joins": [joins, at] if joins else None, "path": flat})
(OUT / "rivers.json").write_text(json.dumps(data, separators=(",", ":")), encoding="utf8")
print("rivers.json", (OUT / "rivers.json").stat().st_size, "bytes")

# ---------------------------------------------------------------- bangladesh.webp
patch = Image.open(PATCH).convert("RGBA")
patch = patch.resize((1280, round(patch.height * 1280 / patch.width)), Image.LANCZOS)
# a wide, soft edge towards the inside, so that the picture grows out of the dots around it
PAD = 100
framed = Image.new("L", (patch.width + 2 * PAD, patch.height + 2 * PAD))
framed.paste(patch.getchannel("A"), (PAD, PAD))
edge = np.asarray(patch.getchannel("A"), np.float32) / 255
# narrow gaps (the bay of Tripura) are closed first, or the soft edges of both sides would meet in a dark hole
framed = framed.filter(ImageFilter.MaxFilter(91)).filter(ImageFilter.MinFilter(91))
wide = np.asarray(framed.filter(ImageFilter.GaussianBlur(26)), np.float32)[PAD:-PAD, PAD:-PAD] / 255
soft = np.clip((wide - 0.5) / 0.46, 0, 1)
patch.putalpha(Image.fromarray(np.uint8(np.round(np.minimum(edge, soft * soft * (3 - 2 * soft)) * 255)), "L"))
for quality in (80, 74, 68, 62, 56, 50):
    patch.save(OUT / "bangladesh.webp", quality=quality, method=6, alpha_quality=60)
    if (OUT / "bangladesh.webp").stat().st_size <= 400_000:
        break
print("bangladesh.webp", patch.size, (OUT / "bangladesh.webp").stat().st_size, "bytes, quality", quality)
