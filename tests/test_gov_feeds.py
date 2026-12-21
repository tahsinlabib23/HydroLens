"""Tests for the GIS feeds: OGC API - Features and WMS."""
from __future__ import annotations

import json
import xml.etree.ElementTree as ET

from canalwatchai import settings


def test_ogc_api_features_and_status(client, tmp_path, monkeypatch):
    # Ensure a test pond-loss layer exists in the test DATA_DIR
    pond_dir = settings.DATA_DIR / "research" / "pond_loss"
    pond_dir.mkdir(parents=True, exist_ok=True)
    (pond_dir / "ogc_test_site.geojson").write_text(
        json.dumps({
            "type": "FeatureCollection",
            "meta": {"before_scene": "2024-12-01", "after_scene": "2025-12-01"},
            "features": [
                {
                    "type": "Feature",
                    "properties": {"score_pct": 81, "area_m2": 1200},
                    "geometry": {"type": "Point", "coordinates": [91.40, 25.07]},
                },
                {
                    "type": "Feature",
                    "properties": {"score_pct": 55, "area_m2": 900},
                    "geometry": {"type": "Point", "coordinates": [89.60, 24.86]},
                },
            ],
        }),
        encoding="utf-8",
    )

    assert client.get("/api/v1/feeds/status").status_code == 200
    assert client.get("/api/v1/feeds/ogc").status_code == 200
    assert "conformsTo" in client.get("/api/v1/feeds/ogc/conformance").json()

    cols = client.get("/api/v1/feeds/ogc/collections").json()["collections"]
    ids = {c["id"] for c in cols}
    assert {"monitoring-regions", "bank-risk", "pond-loss"} <= ids and "hand-flood-susceptibility" not in ids

    items_all = client.get("/api/v1/feeds/ogc/collections/pond-loss/items?bbox=89.0,24.0,92.0,26.0")
    assert items_all.status_code == 200
    assert "application/geo+json" in items_all.headers["content-type"]
    body = items_all.json()
    assert body["numberMatched"] == 2 and body["numberReturned"] == 2

    items_bbox = client.get(
        "/api/v1/feeds/ogc/collections/pond-loss/items?bbox=91.3,25.0,91.5,25.2&limit=1"
    ).json()
    assert items_bbox["numberMatched"] == 1 and items_bbox["numberReturned"] == 1
    assert items_bbox["features"][0]["properties"]["score_pct"] == 81

    assert client.get("/api/v1/feeds/ogc/collections/pond-loss/items?bbox=bad").status_code == 400
    assert client.get("/api/v1/feeds/ogc/collections/unknown/items").status_code == 404
    assert client.get("/api/v1/feeds/ogc/collections/hand-flood-susceptibility/items").status_code == 404
    assert client.get("/api/v1/feeds/cap.xml").status_code == 404
    status = client.get("/api/v1/feeds/status").json()
    assert "cap_v1_2" not in status and "ffwc_live_feed" not in status


def _write_pond_square(name: str = "wms_test_site") -> None:
    pond_dir = settings.DATA_DIR / "research" / "pond_loss"
    pond_dir.mkdir(parents=True, exist_ok=True)
    (pond_dir / f"{name}.geojson").write_text(
        json.dumps({
            "type": "FeatureCollection",
            "features": [{
                "type": "Feature",
                "properties": {"score_pct": 77, "cause_tag": "likely_fill"},
                "geometry": {"type": "Polygon", "coordinates": [[
                    [90.0, 23.0], [90.2, 23.0], [90.2, 23.2], [90.0, 23.2], [90.0, 23.0]]]},
            }],
        }),
        encoding="utf-8",
    )


def test_wms_capabilities_getmap_and_featureinfo(client):
    import io

    from PIL import Image

    from canalwatchai import wms

    _write_pond_square()
    wms.clear_cache()

    caps = client.get("/api/v1/feeds/wms?SERVICE=WMS&REQUEST=GetCapabilities")
    assert caps.status_code == 200
    root = ET.fromstring(caps.content)
    ns = {"w": "http://www.opengis.net/wms"}
    assert root.tag == "{http://www.opengis.net/wms}WMS_Capabilities"
    names = {el.text for el in root.findall(".//w:Layer/w:Name", ns)}
    assert {"monitoring-regions", "bank-risk", "pond-loss"} <= names and "hand-flood-susceptibility" not in names

    # WMS 1.3.0 EPSG:4326 uses lat,lon order: this box is lat 22.9-23.3, lon 89.9-90.3
    base = ("/api/v1/feeds/wms?SERVICE=WMS&VERSION=1.3.0&LAYERS=pond-loss&STYLES="
            "&FORMAT=image/png&TRANSPARENT=TRUE&WIDTH=100&HEIGHT=100")
    r = client.get(base + "&REQUEST=GetMap&CRS=EPSG:4326&BBOX=22.9,89.9,23.3,90.3")
    assert r.status_code == 200 and r.headers["content-type"] == "image/png"
    img = Image.open(io.BytesIO(r.content)).convert("RGBA")
    assert img.size == (100, 100)
    assert img.getpixel((50, 50))[3] > 0      # square centre is painted
    assert img.getpixel((5, 5))[3] == 0       # outside the square stays transparent

    # Same view in CRS:84 (lon,lat) and in web mercator must paint the centre too
    r84 = client.get(base + "&REQUEST=GetMap&CRS=CRS:84&BBOX=89.9,22.9,90.3,23.3")
    assert Image.open(io.BytesIO(r84.content)).convert("RGBA").getpixel((50, 50))[3] > 0
    x0, y0 = wms._merc(89.9, 22.9)
    x1, y1 = wms._merc(90.3, 23.3)
    r3857 = client.get(base + f"&REQUEST=GetMap&CRS=EPSG:3857&BBOX={x0},{y0},{x1},{y1}")
    assert Image.open(io.BytesIO(r3857.content)).convert("RGBA").getpixel((50, 50))[3] > 0

    # WMS 1.1.1 style request (SRS, lon,lat order, X/Y)
    r111 = client.get("/api/v1/feeds/wms?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetFeatureInfo"
                      "&LAYERS=pond-loss&QUERY_LAYERS=pond-loss&STYLES="
                      "&SRS=EPSG:4326&BBOX=89.9,22.9,90.3,23.3&WIDTH=100&HEIGHT=100&X=50&Y=50"
                      "&INFO_FORMAT=application/json")
    hits = r111.json()["features"]
    assert hits and hits[0]["properties"]["cause_tag"] == "likely_fill"

    miss = client.get(base.replace("LAYERS=", "QUERY_LAYERS=pond-loss&LAYERS=")
                      + "&REQUEST=GetFeatureInfo&CRS=EPSG:4326&BBOX=22.9,89.9,23.3,90.3&I=2&J=2&INFO_FORMAT=text/html")
    assert miss.status_code == 200 and "No features here" in miss.text

    legend = client.get("/api/v1/feeds/wms?SERVICE=WMS&REQUEST=GetLegendGraphic&LAYER=bank-risk&FORMAT=image/png")
    assert legend.status_code == 200 and legend.headers["content-type"] == "image/png"

    bad_layer = client.get(base.replace("pond-loss", "nope") + "&REQUEST=GetMap&CRS=CRS:84&BBOX=89,22,91,24")
    assert bad_layer.status_code == 400 and b"LayerNotDefined" in bad_layer.content
    bad_crs = client.get(base + "&REQUEST=GetMap&CRS=EPSG:32646&BBOX=0,0,1,1")
    assert bad_crs.status_code == 400 and b"InvalidCRS" in bad_crs.content
    too_big = client.get(base.replace("WIDTH=100", "WIDTH=99999") + "&REQUEST=GetMap&CRS=CRS:84&BBOX=89,22,91,24")
    assert too_big.status_code == 400
    assert client.get("/api/v1/feeds/wms?SERVICE=WMS&REQUEST=Nope").status_code == 400
    # bad bounding boxes are a 400, never a crash: non-finite, zero-size, or far outside web-mercator
    for bbox, crs in (("nan,22,91,24", "CRS:84"), ("89,22,89.00000001,24", "CRS:84"),
                      ("0,0,1e300,1e300", "EPSG:3857"), ("0,1e10,1,1e10", "EPSG:3857")):
        r = client.get(base + f"&REQUEST=GetMap&CRS={crs}&BBOX={bbox}")
        assert r.status_code == 400 and b"InvalidParameterValue" in r.content, bbox
    # a world-edge 3857 box still renders
    edge = client.get(base + "&REQUEST=GetMap&CRS=EPSG:3857&BBOX=-20037508,-20037508,20037508,20037508")
    assert edge.status_code == 200 and edge.headers["content-type"] == "image/png"
