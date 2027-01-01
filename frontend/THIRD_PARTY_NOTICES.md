# Third-party material in the HydroLens frontend

The libraries listed in `package.json` keep their own licences (see `node_modules/<name>/LICENSE`). The files below were
added to the project itself.

| Material | Where | Source | Licence |
|---|---|---|---|
| Ground pictures: `coast_sand_01`, `sparse_grass`, `brown_mud` (resized) | `src/assets/river/` | [Poly Haven](https://polyhaven.com), supplied with the HydroLens V7 design | CC0 1.0 |
| Stills of the opening scene: `wide`, `tablet`, `phone` (shown until the scene is ready, or when 3D is not available) | `src/assets/river/still/` | Pictures of this app's own scene, made by `tools/build_river_still.mjs` | Same as the project |
| Plants and homestead of the opening scene: `plants-*.webp`, `homestead.webp` | `src/assets/river/` | Drawn for HydroLens; how to make them again is in `src/assets/river/source/` | Same as the project |
| Noto Sans Bengali, regular and bold (converted to WOFF2) | `src/assets/fonts/` | Google Noto fonts, supplied with the HydroLens V7 design | SIL Open Font License 1.1 |
| Plus Jakarta Sans | npm package `@fontsource-variable/plus-jakarta-sans` | Tokotype | SIL Open Font License 1.1 |
| Satellite background of the map | `public/assets/satellite/bangladesh-s2-2026.pmtiles` | Copernicus Sentinel-2 L2A images of 9, 11, 14 and 17 February 2026, read from Microsoft Planetary Computer and processed with `tools/build_satellite_base.py` | Free, full and open Copernicus data; the app shows "Contains modified Copernicus Sentinel data 2026" |
| Land outlines and large rivers on the globe | `src/assets/globe/` | [Natural Earth](https://www.naturalearthdata.com) | Public domain |

## The river scene

The opening scene follows the HydroLens V7 design; its water, land, sky and boats were written again for this app. The
authors of the V7 scene note that they studied the methods of *Sierra Water* by Rehan (MIT code, CC BY 4.0 art,
patch.gg/rehan/sierra-water) and *River3D* (river3d.com); no code or art of either was copied. The scene is an illustration,
not satellite data.

## Map data served by the backend

The map shows its own credits. The main ones: © OpenStreetMap contributors (ODbL) for rivers, canals, wetlands and streets;
geoBoundaries (CC BY 3.0 IGO) for upazila boundaries; Protomaps for the street map format; Copernicus Sentinel-1 and
Sentinel-2 and Landsat (USGS) for the satellite checks.
