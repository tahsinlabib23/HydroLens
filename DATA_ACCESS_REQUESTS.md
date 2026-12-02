# Bangladesh pilot data and access requests

These messages are drafts for the project owner to send. They have not been sent. Keep issued credentials and personal phone numbers out of this file and out of chat.

No paid DLRS maps or fee-based data orders are authorized. Ask for no-cost access only; if an item has a fee, request the price and stop without submitting an order or payment.

## FFWC / BWDB API developer access

**Current official no-cost status (checked 2026-11-07):** The copy-ready message is available as [plain text](docs/requests/FFWC_API_NO_COST_REQUEST.txt) and as an [unsent email draft](docs/requests/FFWC_API_NO_COST_REQUEST.eml). Opening the `.eml` only opens a draft for review; it does not send a message. BWDB's published citizen charter lists *flood forecasting and warning services* as free and names the Executive Engineer, FFWC (`xen.ffwc@bwdb.gov.bd`) as the responsible officer. The [FFWC API portal](https://api.ffwc.gov.bd/) separately says developer documentation is supplied after registration and lists `api.support@bwdb.gov.bd`; it does not state the API registration/use price or data caching/display terms. The free public warning service therefore does not establish that API access or reuse is free. Ask API support first and copy the FFWC office contact only if needed; do not register or use undocumented API routes until the terms are confirmed in writing. Sources: [BWDB central offices](https://en.bwdb.gov.bd/central-offices), [BWDB citizen charter, flood forecasting and warning services](https://objectstorage.ap-dcc-gazipur-1.oraclecloud15.com/n/axvjbnqprylg/b/V2Ministry/o/office-bwdb-chuadanga/2024/12/a4fc698fdd06464dbe433e89f5ac5936.pdf).

### Pilot gauge references to confirm

These are candidate records from BWDB's printed station registers, matched by pilot locality and approximate center distance. They are not configured gauges, are not necessarily hydrologically connected to a pilot canal, and do not establish current telemetry. The historical register copy dated 2026-02-26 lists SW15J, SW49A, SW302, and SW152.2 through 2026-01-31; the separate real-time register dated 2026-02-19 lists SW302 and SW152.2 through 2026-02-18. SW153's historical record ends 2016-03-14. The live SW15J viewer table checked 2026-11-03 reached 2026-08-31 in mMSL, which conflicts with the printed historical register. A manual FFWC observed-water page check on 2026-11-05 showed no rows for candidate names. The current official [observed-water page](https://ffwc.gov.bd/app/observed-water-level) and [hydrograph page](https://ffwc.gov.bd/app/hydrograph) report no data, the public [15-day forecast page](https://ffwc.gov.bd/app/fifteen-days-forecast) reports a last update of 08-10-2026 12:44 PM, and the public [morning-bulletin page](https://ffwc.gov.bd/app/flood-bulletin-morning) surfaces a bulletin dated 23-06-2026. These public-page snapshots do not prove that gauges or data are unavailable through a registered service; they do mean the visible pages do not establish a current, ingestible feed. Request the documented API and freshness metadata before integration.

| Approximate pilot | BWDB station reference(s) | Straight-line distance from approximate pilot center | Confirmation needed |
| --- | --- | ---: | --- |
| Sariakandi | SW15J Mathurpara-Milanpur, Brahmaputra-Jamuna | 2.82 km | Confirm current telemetry and whether this gauge is suitable for the pilot reach. |
| Kazipur | SW49A Kazipur, Brahmaputra-Jamuna | 5.60 km | Confirm current telemetry and whether this gauge is suitable for the pilot reach. |
| Ramchandrapur Khal | SW302 Mirpur, Turag | 2.13 km | Confirm the river/canal connection and any more representative Dhaka gauge. |
| Chaktai Khal | SW153 Chittagong, Karnafuli; SW152.2 Kalurghat, Karnafuli | 3.01 km; 7.98 km | SW153's listed archive ends in 2016; confirm current gauge availability and which station represents Chaktai Khal. |
| Arial Beel sample | No candidate selected | — | Ask BWDB to identify a free current station/forecast source and confirm that it represents the wetland sample; none is inferred from proximity. |

Please confirm or replace these references in the registration reply. For every approved station, request the actual station coordinates, upstream/downstream relationship to the pilot, live or forecast availability, latest-data timestamp and expected latency, units, vertical datum and conversion, quality flags, danger levels, and which station metadata or sample records are available at no charge. Distances are straight-line measurements to operator-seeded AOI centers only; they are not flow-network distances.

The official [BWDB data-rate chart](https://hydrology.bwdb.gov.bd/index.php?id=225&pagetitle=rate_of_data&subid=131) lists fees for some manual hydrology data products, including historical water levels, and the separate [Hydrology portal registration page](https://hydrology.bwdb.gov.bd/index.php?id=76&pagetitle=registration&subid=131) lists a ৳200 registration fee. Do not register or request paid products through that portal under the current no-spend plan. This is separate from the FFWC API portal, which does not publish API registration or usage fees; ask FFWC support to confirm whether read-only developer access and internal display are free before registering.

**To:** api.support@bwdb.gov.bd  
**Optional CC:** xen.ffwc@bwdb.gov.bd  
**Subject:** Request for FFWC API developer registration and read-only documentation

The official [FFWC API portal](https://api.ffwc.gov.bd/) publicly describes real-time water levels, 24- and 48-hour forecasts, historical flood-related data, and station geospatial information. It says developer documentation is supplied after registration. The page does not publish registration or usage fees, the API schema, caching/display permissions, or coverage for the candidate pilot gauges below. BWDB's citizen charter lists its flood forecasting and warning service as free, but that does not establish that API access, local caching, or dashboard display is free. These are advertised API capabilities, not confirmation that any listed station is suitable for a pilot reach. BWDB's separate data-rate chart lists fees for some manual products; the no-spend plan excludes those requests.

Hello FFWC API Support,

I am preparing a Bangladesh-only pilot of CanalWatchAI for Sariakandi and Kazipur (Jamuna), Ramchandrapur Khal (Dhaka), Chaktai Khal (Chattogram), and a small Arial Beel wetland sample (Sreenagar, Munshiganj). Please advise whether read-only developer registration, API use, and internal dashboard display are available at no charge. If any fee applies, please provide the terms and stop; I am not authorizing a paid subscription, data order, or purchase. If access is free, please advise how to register and provide the current API documentation and sample responses.

For a safe integration, please include the official production base URL and version, authentication method, station-list and water-level/forecast routes, required query parameters, timestamps and time zone, units and vertical datum, quality flags, response schema, rate limits, attribution requirements, and whether local caching or internal dashboard display is permitted at no charge. Please identify any BRIMS API files that are still test-only and the supported production service. Please confirm which station(s) actually monitor each pilot reach, whether the station references above are suitable, identify any no-cost station source relevant to Arial Beel, and state which station metadata or sample records can be shared without charge. Do not initiate a fee-based historical archive request.

Thank you.

BRIMS note: the public portal currently describes its data as provisional/testing and says its included API files are test versions. CanalWatchAI does not rely on those endpoints; please confirm the official supported production route and allowed use before integration.

## No-cost map approach

Paid DLRS map copies are no longer part of the active project plan. The app uses the already cached OpenStreetMap waterway lines for free map context, with © OpenStreetMap contributors attribution under ODbL 1.0. These lines are not authoritative parcels or legal canal boundaries.

The dashboard also has the optional Survey of Bangladesh (SoB) Topographic Basemap March 2024 service via NSDI. NSDI's [FAQ](https://new.nsdi.gov.bd/faqs/) permits referencing SoB topographic maps as basemaps but says provider licensing/use policies still apply. The live tile service does not publish its exact reuse terms. The app streams it as display context only, without writing a tile package to project storage or including the layer in analysis or report exports. The official [SoB Data Service portal](https://data.sob.gov.bd/) lists `ad_mrio@sob.gov.bd` as a contact. The unsent draft below asks only about no-cost terms for this specific existing tile service; it does not request any paid product.

The project also now includes the no-cost [geoBoundaries Bangladesh ADM4 layer](https://www.geoboundaries.org/api/current/gbOpen/BGD/ADM4/), with 97 simplified Union Council / city-context polygons intersecting the five pilot rectangles. The metadata identifies BBS/OCHA ROAP and CC BY 3.0 IGO; it reports 2020 as the represented vintage and points to a source catalog for 2015 boundaries. This layer is administrative orientation only. Names and outlines need local confirmation and do not establish legal union jurisdiction, mouza, parcel ownership, or canal edges. The refresh script is `scripts/download_union_boundaries.py`.

**Unsent draft — do not send a paid-data order**

**To:** ad_mrio@sob.gov.bd  
**Subject:** No-cost usage terms for SoB topographic basemap tiles

Hello Survey of Bangladesh GIS/Data Service,

The Bangladesh NSDI publishes the [Topographic Basemap March 2024 tile service](https://server.nsdi.gov.bd/iserver/services/map-zxytiles-TopographicBasemapMarch2024/rest/maps/Topographic_Basemap_March_2024), and its FAQ says SoB topographic maps may be referenced in GIS and web systems subject to SoB policies. Please confirm the terms for displaying this specific live tile service in a small, locally hosted, internal research dashboard for Bangladesh pilot areas.

Is this display permitted at no charge? Please provide the required attribution, any registration or approval requirements, and whether caching, public hosting, screenshots, or including the basemap in exported reports are allowed. If any fee or purchase is required, please state that and treat this message as withdrawn; no purchase or paid access is authorized.

Thank you.

The official [DLRS Integrated Online Map Purchase System](https://map.settlement.gov.bd/) describes CS/RS/SA/BRS map access as a search, payment, and download flow, so account registration alone does not provide a free georeferenced map copy. The separate [Online Land Records and Survey Management portal](https://settlement.gov.bd/) says its visible khatiyans are draft records for ongoing surveys and may change. Treat that portal as manual draft information only; it is not a downloadable CS/RS parcel layer or a legal baseline for CanalWatchAI. No DLRS/cadastral map order, request, or payment is authorized.

No-cost crop-map reference: the public [BARC Crop Zoning portal](https://apps.barc.gov.bd/cropzoning/) provides district/upazila crop-suitability pages without requiring a download account. Current Boro references list Sariakandi in Bogra and Kazipur in Sirajganj; the Sirajganj Groundnut page also lists Kazipur. BARC's methodology describes agro-edaphic/agro-climatic inputs, but these pages do not show a publication vintage, so the dashboard links them only as broad reference context. They are not crop-safety advice or a substitute for local soil, water, and field validation. The separate BARC shapefile site requires signup; verify no fee and exact coverage before using it. No data request or account has been submitted.

The [BWDB BRIMS river inventory](https://nodi.bwdb.gov.bd/) has a public [shapefile export page](https://nodi.bwdb.gov.bd/Export/DdynamicRiverFile), but BWDB describes the database as provisional and for testing, says its API files are test versions, and states all rights are reserved. The page does not provide a clear reuse licence. Do not download or redistribute this layer until BWDB publishes reuse terms or gives permission. It is not a free, authoritative replacement for a local canal or cadastral network.

If administrative labels are needed, use the optional OCHA/HDX Bangladesh COD-AB dataset after checking its current metadata and attribution terms: https://data.humdata.org/dataset/cod-ab-bgd. It is administrative context only and is not a cadastral substitute. No cadastral-map request will be sent and no map purchase is authorized.

### Unsent draft — BARC GIS reference data and no-fee terms

The official BARC [Spatial Database System page](https://barc.gov.bd/pages/static-pages/6922dfed933eb65569e24b15) reports 1:50,000 upazila spatial datasets for 460 upazilas, including mouza boundaries, soil polygons, water bodies, charland and wide rivers. The BARC [shapefile download page](https://apps.barc.gov.bd/maps/index.php?t=shape_file) requires signup and says downloadable maps and datasets are CC BY 4.0 unless otherwise noted; it does not state whether registration or downloads are free or whether the data cover the exact pilot areas. The BARC [Computer and GIS Unit directory](https://barc.gov.bd/pages/officers) lists h.rahman@barc.gov.bd as its director's official contact. This is a candidate regional reference path, not a confirmed CS/RS parcel baseline.

**To:** h.rahman@barc.gov.bd  
**Subject:** BARC GIS coverage and no-fee terms for five Bangladesh pilot areas

Hello BARC Computer and GIS Unit,

I am preparing a Bangladesh-only CanalWatchAI pilot for Sariakandi (Bogura), Kazipur (Sirajganj), Ramchandrapur Khal (Dhaka), Chaktai Khal (Chattogram), and a compact Arial Beel sample (Sreenagar, Munshiganj). Your Spatial Database System page describes 1:50,000 upazila spatial data for 460 upazilas, including mouza boundaries, soil polygons, settlements, water bodies, charland, and wide rivers. Your shapefile page requires signup and states that downloaded maps and datasets are CC BY 4.0 unless otherwise noted.

Could you confirm whether those current datasets cover these five pilot areas and provide the available layers, survey/source vintage, coordinate reference system, scale and accuracy, data format, attribution, and permitted local use and redistribution terms? Please identify whether any layer contains plot/dag boundaries or digitized CS/RS survey features, or whether the available layers are broader mouza/soil/water/charland context only. We will not describe contextual layers as cadastral or legal evidence.

Please also confirm whether signup, download, and use for this local research pilot are available at no charge. If any fee or purchase is required, please state the terms and I will not proceed; no paid access or order is authorized.

Thank you.

No message has been sent and no BARC GIS account or download has been created.

### Unsent draft — BARC Climate Information Management System access and terms

BARC's public [Climate Information Management System](https://apps.barc.gov.bd/climate/) lists daily temperature, rainfall, humidity, cloud coverage, wind, sunshine, potential evapotranspiration, solar radiation, and thermal/moisture regimes. Its public page says the daily data are collected from BMD and requires account signup to view the dashboards. The signup form currently asks for name, profession, organization, purpose, email, phone, and district. It does not publish access fees, station coverage or coordinates, time-series schema, export/API details, or internal-display permissions. BARC's [web applications index](https://apps.barc.gov.bd/) says downloadable maps and datasets are CC BY 4.0 unless otherwise noted; it is unclear whether CIMS records or dashboard displays fall under that statement, so request written confirmation of the applicable license and attribution. No account has been created and no data have been imported.

BARC's official [Computer and GIS Unit data-manager listing](https://apps.barc.gov.bd/pgrfa/index.php?t=datamanager) gives `h.rahman@barc.gov.bd` for Hasan Md. Hamidur Rahman, Director, Computer & GIS Unit. The listing does not identify him as the CIMS administrator; ask the unit to route the message to the Climate Information Management System data owner if needed.

**Subject:** Request for no-cost access terms and data details for BARC Climate Information Management System

**To:** h.rahman@barc.gov.bd (BARC Computer & GIS Unit; routing contact, not confirmed CIMS administrator)

Hello BARC Computer & GIS Unit,

I am preparing a Bangladesh-only research dashboard for Sariakandi and Kazipur (Jamuna), Ramchandrapur Khal (Dhaka), Chaktai Khal (Chattogram), and a compact Arial Beel wetland sample. The public Climate Information Management System lists daily weather variables and says the data are collected from BMD. Before creating an account, could you confirm whether signup, viewing, downloading, and internal display of the relevant daily records are available at no charge? If a fee applies, please provide the price and I will not proceed with the paid option.

Please share the supported account-registration steps, available dates and geographic/station coverage, station identifiers and coordinates, variables and units, time zone, quality/missing-data flags, update latency, and any supported API or export format. BARC's web applications index states that downloadable maps and datasets are CC BY 4.0 unless otherwise noted; please confirm whether that license applies to CIMS records and dashboard displays, including required attribution, local caching, and internal research-dashboards. We will treat any permitted records as contextual weather data only, not as river-level observations or official flood warnings.

Thank you.

This request is unsent. No account signup, data download, or integration is authorized until no-cost access and use terms are confirmed.

### Unsent draft — BARC Crop Zoning API terms and data definitions

BARC's public [Crop Suitability portal](https://portal.cropzoning.gov.bd/cropSuitability) serves upazila-level crop-suitability records through a public JSON endpoint. Its [Terms of Use](https://portal.cropzoning.gov.bd/termsOfUse) provides an accuracy/liability disclaimer but does not specify an API or data-reuse license, the meaning of numeric class fields, or a data vintage. BARC's public contact page lists `info@barc.gov.bd` and `ec-barc@barc.gov.bd`; ask for routing to the Crop Zoning System data owner if needed. No account or paid download has been used.

**To:** info@barc.gov.bd (please route to the Crop Zoning System data owner)

**Subject:** Request for no-cost Crop Zoning API use terms and data definitions

Hello BARC,

I am preparing a Bangladesh-only research dashboard for Sariakandi, Kazipur, Ramchandrapur Khal, Chaktai Khal, and a compact Arial Beel sample. The public Crop Suitability portal currently returns upazila-level crop and season records through its JSON service. Before extending this internal reference, please confirm whether read-only API access and internal dashboard display are available at no charge. If any fee applies, please provide the terms and price; I will not proceed with a paid option.

Please share the supported API documentation or dataset export, current data vintage, numeric fields and their units/meaning, class definitions, geographic scope, update schedule, required attribution, and whether local caching, internal display, public hosting, and redistribution are permitted. Please identify any conditions on use of the crop names, suitability classes, and derived displays. We will not treat upazila summaries as char/field crop advice or use them for decisions until BARC confirms their meaning and a qualified local agronomist reviews the application.

Thank you.

This request is unsent. The live local panel displays BARC's public response as a reference only; public hosting, redistribution, and crop-decision use remain disabled pending written terms.

### Unsent draft — BARI charland crop guidance and no-cost field advice

BARI's current [citizen charter](https://bari.gov.bd/pages/static-pages/6922dde4933eb65569e16f05) lists an initiative farmer's field visit and advice as free, with the Director (Research) as the contact. BARI's current [director contact page](https://bari.gov.bd/pages/static-pages/6922deb6933eb65569e1cced) lists `dir.res@bari.gov.bd`. Ask whether the no-cost service applies to this research pilot and whether current charland guidance is available at no charge. This is a request only; do not buy a handbook, commission a lab test, or proceed if a fee is quoted.

**To:** dir.res@bari.gov.bd  
**Subject:** Request for no-cost BARI charland crop guidance for Bangladesh pilot areas

Dear Director (Research),

I am preparing a Bangladesh-only public-data research pilot for the Jamuna chars near Sariakandi (Bogura) and Kazipur (Sirajganj), together with CanalWatch monitoring areas in Dhaka, Chattogram, and a compact Arial Beel sample. The pilot does not issue crop advice yet; it is seeking current BARI guidance so any future method can be reviewed before use. BARI's [booklet catalogue](https://bari.gov.bd/pages/static-pages/6922dc72933eb65569e106bb) links a Bengali publication on intercropping in the Jamalpur–Sherpur char areas; the copy linked there indicates June 2017. Please confirm whether any recommendations remain current and apply to Sariakandi/Kazipur, and provide current alternatives where available.

Could you point me to current, freely accessible BARI recommendations or crop calendars relevant to Jamuna charlands, including Boro rice, mustard, groundnut, gourd, and maize where applicable? Please include publication date/version, geographic scope, soil and inundation assumptions, and any approved rules or limits for applying the guidance to a specific field. Please also confirm the permitted attribution and whether an internal research dashboard may quote or link the material at no charge.

BARI's citizen charter lists a farmer-requested field visit and advice as a free service. Could you confirm whether this pilot can request that service for Sariakandi/Kazipur and what eligibility, location, and scheduling details are required? I am not requesting paid soil analysis, printed handbooks, or fee-based services. If any part of the data or service costs money, please identify it and I will not proceed with that part.

Thank you.

No message has been sent and no BARI field visit or service has been requested.

## Local validation observations

For field teams or authorized partners, the required handoff format is a GeoJSON `FeatureCollection`. Each observation should include `class`, `observed_at` with time zone, `source` or observer role, `accuracy_m`, and `review_status`. Useful classes are open water, seasonal or vegetation-covered waterway, bare fill, built surface, and unchanged reference. Collect wet- and dry-season observations near the satellite acquisition dates. Do not include residents' personal details unless collection and use have been approved.

