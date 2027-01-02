"""OGC Web Map Service (WMS 1.3.0, with 1.1.1 requests accepted) over the HydroLens OGC collections.

Renders the same features as the OGC API - Features endpoint (monitoring regions, Bank-Risk v3
strips, pond/wetland loss candidates) to transparent PNG images, so older GIS
setups (QGIS/ArcGIS WMS connections, GeoServer cascades, web viewers) can add HydroLens layers.

Supported: GetCapabilities, GetMap (image/png), GetFeatureInfo (JSON, HTML, plain text).
CRS: EPSG:4326 (lat,lon axis order in 1.3.0), CRS:84 (lon,lat) and EPSG:3857 (web mercator).
"""
from __future__ import annotations

import html
import io
import json
import math
import threading
import time
import xml.etree.ElementTree as ET
from dataclasses import dataclass, field
from typing import Any

from PIL import Image, ImageDraw
from shapely.geometry import Point, shape
from shapely.strtree import STRtree

from . import gov_feeds

MAX_SIZE = 4096
CACHE_TTL_SECONDS = 60.0
BD_EXTENT = (88.0, 20.55, 92.72, 26.66)  # west, south, east, north
SUPPORTED_CRS = ("EPSG:4326", "CRS:84", "EPSG:3857")
_R = 6378137.0
_MERC_MAX_LAT = 85.0511287798


class WMSError(Exception):
    """A WMS request error, returned to the client as a ServiceExceptionReport."""

    def __init__(self, message: str, code: str | None = None, status: int = 400):
        super().__init__(message)
        self.code = code
        self.status = status


# ---------------------------------------------------------------- styles

def _rgba(hex_colour: str, alpha: int) -> tuple[int, int, int, int]:
    h = hex_colour.lstrip("#")
    return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), alpha


@dataclass(frozen=True)
class _Style:
    fill: tuple[int, int, int, int] | None
    stroke: tuple[int, int, int, int]
    width: int


_REGION_STYLE = _Style(_rgba("#2563eb", 28), _rgba("#1d4ed8", 230), 2)
_BANK_COLOURS = {"low": "#16a34a", "moderate": "#facc15", "high": "#f97316", "very_high": "#dc2626"}
_POND_COLOURS = {"likely_fill": "#b45309", "likely_plants": "#16a34a", "unclear": "#9333ea"}


def _style_for(layer: str, props: dict[str, Any]) -> _Style:
    if layer == "monitoring-regions":
        return _REGION_STYLE
    if layer == "bank-risk":
        colour = _BANK_COLOURS.get(str(props.get("level")), "#6b7280")
        return _Style(None, _rgba(colour, 235), 2 if props.get("kind") == "char" else 3)
    colour = _POND_COLOURS.get(str(props.get("cause_tag")), "#9333ea")
    strong = props.get("tier") == "strong"
    return _Style(_rgba(colour, 190 if strong else 120), _rgba(colour, 240), 4 if strong else 2)


LEGENDS: dict[str, list[tuple[str, str]]] = {
    "monitoring-regions": [("#1d4ed8", "Monitoring area")],
    "bank-risk": [(c, f"Erosion risk: {k.replace('_', ' ')}") for k, c in _BANK_COLOURS.items()],
    "pond-loss": [("#9333ea", "Water-loss candidate (unclear/untagged)"), ("#b45309", "Likely earth fill"),
                  ("#16a34a", "Likely plants (e.g. water hyacinth)"), ("#4b5563", "Thick outline: strong sign, check first")],
}


# ---------------------------------------------------------------- feature cache

@dataclass
class _Layer:
    features: list[dict[str, Any]]
    geoms: list[Any]
    tree: STRtree | None
    loaded: float = field(default_factory=time.monotonic)


_cache: dict[str, _Layer] = {}
_lock = threading.Lock()


def _layer(name: str) -> _Layer:
    with _lock:
        hit = _cache.get(name)
        if hit is not None and time.monotonic() - hit.loaded < CACHE_TTL_SECONDS:
            return hit
    feats = gov_feeds.load_ogc_collection_features(name) or []
    kept, geoms = [], []
    for f in feats:
        try:
            g = shape(f["geometry"])
        except Exception:  # malformed geometry in a research file: skip it, keep serving the rest
            continue
        if g.is_empty:
            continue
        kept.append(f)
        geoms.append(g)
    lyr = _Layer(kept, geoms, STRtree(geoms) if geoms else None)
    with _lock:
        _cache[name] = lyr
    return lyr


def clear_cache() -> None:
    with _lock:
        _cache.clear()


# ---------------------------------------------------------------- request parsing

def _lower_keys(params: dict[str, str]) -> dict[str, str]:
    return {k.lower(): v for k, v in params.items()}


def _need(p: dict[str, str], key: str) -> str:
    val = p.get(key)
    if val is None or val == "":
        raise WMSError(f"Missing parameter: {key.upper()}", "MissingParameterValue")
    return val


def _int(p: dict[str, str], key: str) -> int:
    raw = _need(p, key)
    try:
        return int(raw)
    except ValueError as exc:
        raise WMSError(f"{key.upper()} must be an integer", "InvalidParameterValue") from exc


@dataclass
class _View:
    crs: str
    west: float
    south: float
    east: float
    north: float  # in the CRS's own x/y units (degrees or metres), x = east-west
    width: int
    height: int


def _parse_view(p: dict[str, str]) -> _View:
    version = p.get("version", "1.3.0")
    crs_key = "crs" if version.startswith("1.3") else "srs"
    crs = (p.get(crs_key) or p.get("crs") or p.get("srs") or "").upper()
    if not crs:
        raise WMSError(f"Missing parameter: {crs_key.upper()}", "MissingParameterValue")
    if crs == "EPSG:900913":
        crs = "EPSG:3857"
    if crs not in SUPPORTED_CRS:
        raise WMSError(f"Unsupported CRS {crs}; use one of {', '.join(SUPPORTED_CRS)}", "InvalidCRS")
    try:
        a, b, c, d = [float(x) for x in _need(p, "bbox").split(",")]
    except ValueError as exc:
        raise WMSError("BBOX must be 4 comma-separated numbers", "InvalidParameterValue") from exc
    if crs == "EPSG:4326" and version.startswith("1.3"):
        a, b, c, d = b, a, d, c  # WMS 1.3.0 EPSG:4326 axis order is lat,lon
    if not all(map(math.isfinite, (a, b, c, d))) or c <= a or d <= b:
        raise WMSError("BBOX must have min < max on both axes", "InvalidParameterValue")
    # a near-zero span makes the pixel scale overflow; 1e-7 deg (~1 cm) / 0.01 m is far below any real map
    if min(c - a, d - b) < (0.01 if crs == "EPSG:3857" else 1e-7):
        raise WMSError("BBOX is too small", "InvalidParameterValue")
    limit = _MERC_MAX_XY * 1.01 if crs == "EPSG:3857" else 1e4
    if max(abs(a), abs(b), abs(c), abs(d)) > limit:
        raise WMSError("BBOX is outside the world extent for this CRS", "InvalidParameterValue")
    width, height = _int(p, "width"), _int(p, "height")
    if not (1 <= width <= MAX_SIZE and 1 <= height <= MAX_SIZE):
        raise WMSError(f"WIDTH and HEIGHT must be 1-{MAX_SIZE}", "InvalidParameterValue")
    return _View(crs, a, b, c, d, width, height)


def _layers(p: dict[str, str], key: str) -> list[str]:
    names = list(dict.fromkeys(n.strip() for n in _need(p, key).split(",") if n.strip()))  # each layer is drawn once
    for n in names:
        if n not in gov_feeds.OGC_COLLECTION_DEFS:
            raise WMSError(f"Unknown layer: {n}", "LayerNotDefined")
    return names


# ---------------------------------------------------------------- projection helpers

def _merc(lon: float, lat: float) -> tuple[float, float]:
    lat = max(-_MERC_MAX_LAT, min(_MERC_MAX_LAT, lat))
    return _R * math.radians(lon), _R * math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))


_MERC_MAX_XY = _R * math.pi  # half the web-mercator world width; beyond it exp() can overflow


def _inv_merc(x: float, y: float) -> tuple[float, float]:
    x = max(-_MERC_MAX_XY, min(_MERC_MAX_XY, x))
    y = max(-_MERC_MAX_XY, min(_MERC_MAX_XY, y))
    return math.degrees(x / _R), math.degrees(2 * math.atan(math.exp(y / _R)) - math.pi / 2)


def _view_lonlat_bbox(v: _View) -> tuple[float, float, float, float]:
    if v.crs == "EPSG:3857":
        w, s = _inv_merc(v.west, v.south)
        e, n = _inv_merc(v.east, v.north)
        return w, s, e, n
    return v.west, v.south, v.east, v.north


def _to_pixels(v: _View):
    sx = v.width / (v.east - v.west)
    sy = v.height / (v.north - v.south)
    merc = v.crs == "EPSG:3857"

    def conv(coords) -> list[tuple[float, float]]:
        out = []
        for lon, lat, *_ in coords:
            x, y = _merc(lon, lat) if merc else (lon, lat)
            out.append(((x - v.west) * sx, (v.north - y) * sy))
        return out

    return conv


def _pixel_to_lonlat(v: _View, i: float, j: float) -> tuple[float, float]:
    x = v.west + (i + 0.5) * (v.east - v.west) / v.width
    y = v.north - (j + 0.5) * (v.north - v.south) / v.height
    return _inv_merc(x, y) if v.crs == "EPSG:3857" else (x, y)


# ---------------------------------------------------------------- GetMap

def _parts(geom) -> list:
    return list(geom.geoms) if hasattr(geom, "geoms") else [geom]


def _visible(name: str, v: _View) -> list[int]:
    lyr = _layer(name)
    if lyr.tree is None:
        return []
    from shapely.geometry import box

    return sorted(int(i) for i in lyr.tree.query(box(*_view_lonlat_bbox(v))))


def get_map(params: dict[str, str]) -> bytes:
    p = _lower_keys(params)
    names = _layers(p, "layers")
    fmt = (p.get("format") or "image/png").lower()
    if fmt not in ("image/png", "png"):
        raise WMSError("Only FORMAT=image/png is supported", "InvalidFormat")
    styles = [s.strip() for s in p.get("styles", "").split(",")] if p.get("styles") else []
    if any(s not in ("", "default") for s in styles):
        raise WMSError("Only the default style is available", "StyleNotDefined")
    v = _parse_view(p)
    transparent = (p.get("transparent") or "true").lower() == "true"
    bg = p.get("bgcolor", "0xFFFFFF").lower().replace("0x", "#")
    try:
        base = _rgba(bg, 0 if transparent else 255)
    except ValueError as exc:
        raise WMSError("BGCOLOR must look like 0xRRGGBB", "InvalidParameterValue") from exc

    img = Image.new("RGBA", (v.width, v.height), base)
    conv = _to_pixels(v)
    for name in names:  # first named layer is drawn first (bottom), per WMS
        lyr = _layer(name)
        # One fill mask per fill colour and one stroke list per layer: cost grows with the image size
        # times the number of colours, not times the number of features.
        fill_masks: dict[tuple[int, int, int, int], Image.Image] = {}
        strokes: list[tuple[str, list[tuple[float, float]], _Style]] = []
        for idx in _visible(name, v):
            feat, geom = lyr.features[idx], lyr.geoms[idx]
            style = _style_for(name, feat.get("properties") or {})
            for part in _parts(geom):
                if part.geom_type == "Polygon":
                    ext = conv(part.exterior.coords)
                    if len(ext) < 3:
                        continue
                    if style.fill is not None:
                        mask = fill_masks.get(style.fill)
                        if mask is None:
                            mask = fill_masks[style.fill] = Image.new("L", img.size, 0)
                        md = ImageDraw.Draw(mask)
                        md.polygon(ext, fill=255)
                        for hole in part.interiors:
                            if len(hole.coords) >= 3:
                                md.polygon(conv(hole.coords), fill=0)
                    strokes.append(("line", ext + [ext[0]], style))
                elif part.geom_type == "LineString":
                    pts = conv(part.coords)
                    if len(pts) >= 2:
                        strokes.append(("line", pts, style))
                elif part.geom_type == "Point":
                    strokes.append(("point", conv([part.coords[0]]), style))
        if not fill_masks and not strokes:
            continue
        overlay = Image.new("RGBA", img.size, (0, 0, 0, 0))
        for colour, mask in fill_masks.items():
            overlay.paste(Image.new("RGBA", img.size, colour), (0, 0), mask)
        draw = ImageDraw.Draw(overlay)
        for kind, pts, style in strokes:
            if kind == "line":
                draw.line(pts, fill=style.stroke, width=style.width, joint="curve")
            else:
                (x, y), r = pts[0], 3
                draw.ellipse((x - r, y - r, x + r, y + r), fill=style.stroke)
        img = Image.alpha_composite(img, overlay)
    buf = io.BytesIO()
    (img if transparent else img.convert("RGB")).save(buf, format="PNG", optimize=False)
    return buf.getvalue()


# ---------------------------------------------------------------- GetFeatureInfo

def get_feature_info(params: dict[str, str]) -> tuple[str, str]:
    """Return (body, media_type)."""
    p = _lower_keys(params)
    names = _layers(p, "query_layers")
    v = _parse_view(p)
    version = p.get("version", "1.3.0")
    i_key, j_key = ("i", "j") if version.startswith("1.3") else ("x", "y")
    i, j = _int(p, i_key), _int(p, j_key)
    if not (0 <= i < v.width and 0 <= j < v.height):
        raise WMSError(f"{i_key.upper()}/{j_key.upper()} outside the map", "InvalidPoint")
    try:
        count = max(1, min(50, int(p.get("feature_count", "5"))))
    except ValueError as exc:
        raise WMSError("FEATURE_COUNT must be an integer", "InvalidParameterValue") from exc
    lon, lat = _pixel_to_lonlat(v, i, j)
    # tolerance: 4 pixels in degrees at this scale, so thin bank lines and small ponds are clickable
    w, s, e, n = _view_lonlat_bbox(v)
    tol = 4 * max((e - w) / v.width, (n - s) / v.height)
    probe = Point(lon, lat).buffer(tol)
    hits: list[dict[str, Any]] = []
    for name in names:
        lyr = _layer(name)
        if lyr.tree is None:
            continue
        for idx in sorted(int(k) for k in lyr.tree.query(probe, predicate="intersects")):
            f = lyr.features[idx]
            hits.append({"type": "Feature", "id": f.get("id"), "layer": name,
                         "properties": f.get("properties") or {}, "geometry": None})
            if len(hits) >= count:
                break
        if len(hits) >= count:
            break

    fmt = (p.get("info_format") or "application/json").lower()
    if fmt in ("application/json", "application/geo+json", "application/vnd.geo+json"):
        return json.dumps({"type": "FeatureCollection", "features": hits}, ensure_ascii=False), "application/json"
    if fmt == "text/html":
        rows = []
        for h in hits:
            props = "".join(f"<tr><th>{html.escape(str(k))}</th><td>{html.escape(str(val))}</td></tr>"
                            for k, val in h["properties"].items())
            rows.append(f"<h4>{html.escape(h['layer'])}</h4><table>{props}</table>")
        body = "".join(rows) or "<p>No features here.</p>"
        return f"<!DOCTYPE html><html><head><meta charset='utf-8'></head><body>{body}</body></html>", "text/html; charset=utf-8"
    if fmt == "text/plain":
        lines = []
        for h in hits:
            lines.append(f"[{h['layer']}] {h['id']}")
            lines.extend(f"  {k} = {val}" for k, val in h["properties"].items())
        return "\n".join(lines) or "No features here.", "text/plain; charset=utf-8"
    raise WMSError("INFO_FORMAT must be application/json, text/html or text/plain", "InvalidFormat")


# ---------------------------------------------------------------- GetLegendGraphic

def get_legend(params: dict[str, str]) -> bytes:
    p = _lower_keys(params)
    name = _need(p, "layer")
    if name not in LEGENDS:
        raise WMSError(f"Unknown layer: {name}", "LayerNotDefined")
    entries = LEGENDS[name]
    img = Image.new("RGBA", (260, 8 + 20 * len(entries)), (255, 255, 255, 255))
    d = ImageDraw.Draw(img)
    for k, (colour, label) in enumerate(entries):
        y = 6 + 20 * k
        d.rectangle((6, y, 22, y + 12), fill=_rgba(colour, 255), outline=(60, 60, 60, 255))
        d.text((30, y), label, fill=(20, 20, 20, 255))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


# ---------------------------------------------------------------- GetCapabilities

def capabilities_xml(base_url: str) -> str:
    url = f"{base_url.rstrip('/')}/api/v1/feeds/wms?"
    ns = "http://www.opengis.net/wms"
    xlink = "http://www.w3.org/1999/xlink"
    ET.register_namespace("", ns)
    ET.register_namespace("xlink", xlink)
    q = lambda t: f"{{{ns}}}{t}"  # noqa: E731

    root = ET.Element(q("WMS_Capabilities"), {"version": "1.3.0"})
    svc = ET.SubElement(root, q("Service"))
    ET.SubElement(svc, q("Name")).text = "WMS"
    ET.SubElement(svc, q("Title")).text = "HydroLens (CanalWatchAI) Bangladesh waterway layers"
    ET.SubElement(svc, q("Abstract")).text = (
        "Screening layers for Bangladesh: monitoring areas, riverbank erosion "
        "risk and pond/wetland water-loss candidates. Flags to check, not proof. Same data as the "
        "OGC API - Features endpoint at /api/v1/feeds/ogc."
    )
    ET.SubElement(svc, q("OnlineResource"), {f"{{{xlink}}}type": "simple", f"{{{xlink}}}href": url})
    ET.SubElement(svc, q("Fees")).text = "none"
    ET.SubElement(svc, q("AccessConstraints")).text = "none"
    ET.SubElement(svc, q("MaxWidth")).text = str(MAX_SIZE)
    ET.SubElement(svc, q("MaxHeight")).text = str(MAX_SIZE)

    cap = ET.SubElement(root, q("Capability"))
    req = ET.SubElement(cap, q("Request"))

    def op(name: str, formats: list[str]) -> None:
        el = ET.SubElement(req, q(name))
        for f in formats:
            ET.SubElement(el, q("Format")).text = f
        http = ET.SubElement(ET.SubElement(el, q("DCPType")), q("HTTP"))
        get = ET.SubElement(http, q("Get"))
        ET.SubElement(get, q("OnlineResource"), {f"{{{xlink}}}type": "simple", f"{{{xlink}}}href": url})

    op("GetCapabilities", ["text/xml"])
    op("GetMap", ["image/png"])
    op("GetFeatureInfo", ["application/json", "text/html", "text/plain"])
    exc = ET.SubElement(cap, q("Exception"))
    ET.SubElement(exc, q("Format")).text = "XML"

    w, s, e, n = BD_EXTENT
    top = ET.SubElement(cap, q("Layer"))
    ET.SubElement(top, q("Title")).text = "HydroLens"
    for c in SUPPORTED_CRS:
        ET.SubElement(top, q("CRS")).text = c

    def extents(parent: ET.Element) -> None:
        geo = ET.SubElement(parent, q("EX_GeographicBoundingBox"))
        for tag, val in (("westBoundLongitude", w), ("eastBoundLongitude", e),
                         ("southBoundLatitude", s), ("northBoundLatitude", n)):
            ET.SubElement(geo, q(tag)).text = str(val)
        ET.SubElement(parent, q("BoundingBox"), {"CRS": "CRS:84", "minx": str(w), "miny": str(s), "maxx": str(e), "maxy": str(n)})
        ET.SubElement(parent, q("BoundingBox"), {"CRS": "EPSG:4326", "minx": str(s), "miny": str(w), "maxx": str(n), "maxy": str(e)})
        mw, ms = _merc(w, s)
        me, mn = _merc(e, n)
        ET.SubElement(parent, q("BoundingBox"), {"CRS": "EPSG:3857", "minx": f"{mw:.1f}", "miny": f"{ms:.1f}",
                                                 "maxx": f"{me:.1f}", "maxy": f"{mn:.1f}"})

    extents(top)
    for name, spec in gov_feeds.OGC_COLLECTION_DEFS.items():
        lyr = ET.SubElement(top, q("Layer"), {"queryable": "1", "opaque": "0"})
        ET.SubElement(lyr, q("Name")).text = name
        ET.SubElement(lyr, q("Title")).text = spec["title"]
        ET.SubElement(lyr, q("Abstract")).text = spec["description"]
        extents(lyr)
        style = ET.SubElement(lyr, q("Style"))
        ET.SubElement(style, q("Name")).text = "default"
        ET.SubElement(style, q("Title")).text = "Default"
        legend = ET.SubElement(style, q("LegendURL"), {"width": "260", "height": str(8 + 20 * len(LEGENDS[name]))})
        ET.SubElement(legend, q("Format")).text = "image/png"
        ET.SubElement(legend, q("OnlineResource"), {
            f"{{{xlink}}}type": "simple",
            f"{{{xlink}}}href": f"{url}SERVICE=WMS&REQUEST=GetLegendGraphic&FORMAT=image/png&LAYER={name}",
        })
    return '<?xml version="1.0" encoding="UTF-8"?>\n' + ET.tostring(root, encoding="unicode")


def exception_xml(err: WMSError) -> str:
    code = f' code="{html.escape(err.code)}"' if err.code else ""
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<ServiceExceptionReport version="1.3.0" xmlns="http://www.opengis.net/ogc">'
        f"<ServiceException{code}>{html.escape(str(err))}</ServiceException></ServiceExceptionReport>"
    )
