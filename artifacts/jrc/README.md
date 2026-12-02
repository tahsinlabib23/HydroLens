# Sariakandi JRC bankline profile · exploratory

Generated 2026-11-06 from CanalWatchAI's local read-only JRC bankline profile route.

- Baseline line: `[89.638, 24.885]` to `[89.626, 24.850]` (WGS84); approximate east-side water edge inferred from the 2021 JRC class raster. It has not been reviewed by a local operator or surveyor.
- Land side: left of the directed baseline.
- Layout: 82 stations, nominally 50 m apart; each station samples a 600 m cross-bank line. 82 stations had at least one unique edge. 81 stations met the annual endpoint-rate span rule; 53 met the monthly span rule.
- Endpoint-rate ranges across those stations: annual -20.714 to 78.686 m/year; monthly -38.824 to 197.143 m/year. Ten of 53 monthly rates have magnitude above 100 m/year. This spread is a warning about coarse edge selection and sensitivity, not an erosion-risk result.
- Inputs: EC JRC Global Surface Water Yearly History (1984–2021, about 30 m) and JRC v1.5 Monthly History (2022-01–2024-12, about 30 m). The annual and monthly products are kept separate; there are no missing source periods in this local cache.
- Files: full API response JSON; one station-summary CSV; one long CSV with per-station annual/monthly positions, coverage, and status.

Every rate is a signed first-to-last valid-edge difference divided by elapsed time, not a fitted trend. These coarse, selectively observed edges are not field-validated erosion rates, forecasts, official banklines, legal boundaries, or parcel evidence. Multiple channels, islands, seasonal water and the operator-selected land side can change which edge is measured. Do not use the values for relocation, crop, enforcement, or safety decisions. Obtain local review and dated field measurements before making any operational claim.

Source endpoints used by the project: annual history at `https://di-jrcglobaldata.img.arcgis.com/arcgis/rest/services/GSW_Yearly_History_TimeEnabled/ImageServer/exportImage`; monthly history at `https://s3.waw4-1.cloudferro.com/swift/v1/global-surface-water/download2024/monthlyhistory/VER1-5`.
