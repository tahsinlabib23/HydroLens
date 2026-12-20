# GIS Feeds (OGC API – Features and WMS)

HydroLens exposes standard machine-readable feeds for GIS teams (QGIS / ArcGIS) at BWDB, RAJUK, DoE, city corporations and NGOs.

> **Flood alerts were removed (Dec 2026).** HydroLens no longer forecasts floods. The CAP v1.2 flood feed, the FFWC gauge adapter and the HAND flood-susceptibility collection were removed with the flood models. FFWC (BWDB) is the official flood warning source. The old code is in `archive/flood/`.

## 1. Feed Status
- `GET /api/v1/feeds/status` reports OGC feature counts and the WMS capabilities URL.

## 2. OGC API – Features (QGIS / ArcGIS Ready)
- **Landing page:** `GET /api/v1/feeds/ogc`
- **Conformance:** `GET /api/v1/feeds/ogc/conformance`
- **Collections:** `GET /api/v1/feeds/ogc/collections`
  - `monitoring-regions`
  - `bank-risk`
  - `pond-loss`
- **Items:** `GET /api/v1/feeds/ogc/collections/{collection_id}/items?bbox=west,south,east,north&limit=500&offset=0` (`application/geo+json`).

To load in **QGIS**: *Layer → Add Layer → Add WFS / OGC API - Features Layer… → New*, and paste `http://<host>/api/v1/feeds/ogc`.

### WMS 1.3.0 (map images, for older GIS setups)
The same three collections are also served as ready-drawn transparent PNG map layers, for GIS tools or web viewers that only take WMS (`canalwatchai/wms.py`).

- **Capabilities:** `GET /api/v1/feeds/wms?SERVICE=WMS&REQUEST=GetCapabilities`
- **Layers:** `monitoring-regions`, `bank-risk`, `pond-loss` (one `default` style each; colours match the app)
- **Operations:** `GetMap` (`image/png`, up to 4096×4096), `GetFeatureInfo` (`application/json`, `text/html`, `text/plain`), `GetLegendGraphic`
- **CRS:** `EPSG:4326` (lat,lon axis order in 1.3.0), `CRS:84`, `EPSG:3857`. WMS 1.1.1 requests (`SRS`, `X`/`Y`) are accepted too.
- Errors come back as a `ServiceExceptionReport` XML with HTTP 400. Features are re-read from disk at most once a minute, so rebuilt layers show up without a restart.

To load in **QGIS**: *Layer → Add Layer → Add WMS/WMTS Layer… → New*, and paste `http://<host>/api/v1/feeds/wms`.
