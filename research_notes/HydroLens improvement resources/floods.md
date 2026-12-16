# Free resources to improve HydroLens flood forecasting, validation and flood-extent mapping (Bangladesh)

Research date: 2026-12-16. About 20 search/fetch calls. "Verified" means the page loaded or a search returned it with matching content. "Not opened" means I only saw a search snippet.

## Q1. What exactly is free and legally usable for observed water level / danger levels, and what needs an account?

### Takeaway
No source I found gives free, bulk, licensed downloads of FFWC/BWDB observed water-level history plus danger levels. The realistic routes are: (a) the FFWC API, which needs registration; (b) daily FFWC bulletin PDFs, which list each station's water level and danger level and can be parsed going forward; (c) the BWDB Hydrology "Data Request" form; (d) small research redistributions (Mendeley, CC BY 4.0) for a few Ganges stations. The HaorFloodAlert repo (github.com/shkoli/HaorFloodAlert) is the closest public pipeline that labels Haor events against gauge records.

### Cited Findings
**FFWC API (registration needed, terms unpublished)**
- api.ffwc.gov.bd describes current water-level readings at river stations, "past water level readings and flood events", 24/48 h forecasts for critical points, flood warnings and station locations. It says the "Developer Documentation" is "provided upon registration". It names no endpoints, auth scheme or terms of use, and does not mention danger levels. Support: api.support@bwdb.gov.bd. — [api.ffwc.gov.bd](https://api.ffwc.gov.bd/) (fetched)
- A second host, api3.ffwc.gov.bd, appears in search results with a `data_load` endpoint and "real-time water levels, historical readings, station location". My fetch failed with a DNS error (ENOTFOUND), so it is either down or blocked outside Bangladesh. — [api3.ffwc.gov.bd](https://api3.ffwc.gov.bd) (search snippet only)
- Weakness fixed: it would replace the GloFAS reanalysis labels with observed water level above danger level. Effort: low to medium once access is granted. Blocker: registration, with unknown approval and licence. Ask the support address in writing about redistribution in a free web app.

**FFWC daily bulletins (free PDFs, scrapeable going forward)**
- The bulletins list each station's water level, 24 h rise/fall and danger level in metres, and flag stations above danger level. Mirrors on BAMIS: [ffbev.pdf](https://bamis.gov.bd/res/public/ffwc/ffbev.pdf), [fbull.pdf](https://bamis.gov.bd/res/ffwc/fbull.pdf), [ffc5.pdf](https://bamis.gov.bd/res/ffwc/ffc5.pdf) (search results, not opened)
- Use: a daily cron job that saves and parses the PDF builds an observed WL/DL archive from now on. It also gives the official danger-level table per station, which is needed to define labels. No licence terms were found, so treat it as public government information, attribute FFWC, and do not mass-redistribute the raw data without permission.

**data.gov.bd "Daily Water Levels Data"**
- This only links to the FFWC chart page. There is no bulk file. — [data.gov.bd resource](https://data.gov.bd/dataset/daily-water-levels-data/resource/a25f536d-b12c-4b5f-9f60-884d695e4fe1)

**BWDB Hydrology data request**
- A BWDB user guide (in Bengali) describes a "Data Request" menu with "Data Availability" for surface-water Water Level, Rainfall and Discharge, and a request form. — [pani.bwdb.gov.bd guide PDF](https://pani.bwdb.gov.bd/archive/pdf/8483.pdf) (search snippet)
- BWDB runs about 344 surface-water level gauge stations (per a BWDB document found in the same search). The search did not confirm whether hydrology.bwdb.gov.bd is live, or whether requests are free or charged. The WMO describes the FFWC network as about 90 hydrological stations and 60 rain gauges, read several times a day. — [WMO](https://wmo.int/node/25420)

**Research redistributions**
- Mendeley "Hydrological Dataset for Ganges Basin": Bokulpur Ghat, Hardinge Bridge and Rajbari; water level, discharge, sediment, precipitation and temperature; 2000-2022; CSV/XLS; **CC BY 4.0**; described as validated by BWDB. The time step is not stated. These are Ganges stations, not Haor. — [Mendeley sx4m6tdwb7](https://data.mendeley.com/datasets/sx4m6tdwb7/1) (fetched)
- Mendeley "Observed Water Levels at a Channel of the Karnafuli River (2022-2024)": tidal, Chattogram. — [Mendeley bwpj3hw263](https://data.mendeley.com/datasets/bwpj3hw263) (not opened)
- No Zenodo or HydroShare record redistributing FFWC/BWDB station series turned up.

### Inferences
- The fastest legal path to observed ground truth for the NE Haor model: (1) start archiving FFWC bulletins daily now; (2) register for the FFWC API and request history for Sunamganj (SW269), Sylhet, Kanairghat, Sheola, Muslimpur and Derai stations; (3) file a BWDB Hydrology data request for 2014-2024 history. Re-score the AUC 0.92 model on "observed WL > danger level", or better, on a Haor-specific flash-flood level (see Q4).
- Until then, keep GloFAS-reanalysis skill numbers labelled as "agreement with GloFAS" in the UI, not "flood skill".

### Gaps
- FFWC API terms, rate limits and whether history goes back further than recent seasons are all unknown. Email api.support@bwdb.gov.bd to find out.
- No official machine-readable danger-level table was found online. It has to be parsed from the bulletins.

## Q2. Recent ML/forecast verification studies against Bangladesh stations, and GloFAS / Google Flood Hub skill and openness

### Takeaway
GloFAS skill at Bangladesh stations has been evaluated with decision-relevant scores (POD/FAR), but not with KGE in anything I found. Newer GloFAS versions are not uniformly better on the Brahmaputra. Google's Flood Forecasting API is free (CC BY 4.0) but needs a waitlist and a Google Cloud project. Bangladesh is a flagship country with government-set warning and danger levels. The Haor-specific ML preprint (HaorFloodAlert) has public code and reports AUC 0.939.

### Cited Findings
**GloFAS skill in Bangladesh**
- Hossain et al. 2023 (J Flood Risk Management, doi 10.1111/jfr3.12959) evaluated GloFAS reforecasts for 1999-2018 on the Brahmaputra and Ganges in Bangladesh using decision-led criteria. On the Brahmaputra, v2.1 beat v3.1, especially for low and medium floods. On the Ganges, v3.1 improved POD at lead times over 10 days. Both versions showed limited skill for the most extreme floods. — [PreventionWeb summary](https://www.preventionweb.net/publication/decision-led-evaluation-approach-flood-forecasting-system-developments-application); [open PDF (Polimi)](https://re.public.polimi.it/retrieve/ff565517-fc22-471c-a05f-739296ef6f84/J%20Flood%20Risk%20Management%20-%202023%20-%20Hossain%20-%20A%20decision%e2%80%90led%20evaluation%20approach%20for%20flood%20forecasting%20system%20developments.pdf)
- An EGU21 abstract evaluated GloFAS reforecasts for 1997-2019 against observed gauge discharge and ERA5 using ROC, FAR and POD. It reports the onset of the 2020 monsoon flood was predicted 15 days ahead. — [EGU21-13746](https://meetingorganizer.copernicus.org/EGU21/EGU21-13746.html)
- ECMWF case study: Bahadurabad (Brahmaputra) forecasts from 28 July 2017 compared across the new and old GloFAS. — [ECMWF](https://www.ecmwf.int/node/25389)
- PhD thesis (Md Sazzad Hossain, Reading) with more station detail. — [CentAUR PDF](https://centaur.reading.ac.uk/121594/1/HOSSAIN_Thesis_Md%20Sazzad%20Hossain_Redacted.pdf) (not opened)
- Relevance: these papers support adding POD/FAR/CSI scored against observed danger-level exceedance to the HydroLens verification page. They also warn that a GloFAS version change can reduce Brahmaputra skill, so HydroLens's 2-year GloFAS threshold should be bias-checked per station.

**Google Flood Hub / Flood Forecasting API**
- The API is "public and offered at no charge", licensed CC BY 4.0. Access: join a waitlist, then on approval reply with a Google Cloud project ID, create an API key and enable the API. Gauges use `subhybas_` IDs and are found with `SearchGaugesByArea`. A Nov 2026 model upgrade recalibrated return-period thresholds. Related datasets: Inundation History (1999-2020) and the Google Runoff Reanalysis & Reforecast (GRRR, 1981-2025). The page itself does not list coverage countries. — [developers.google.com/flood-forecasting](https://developers.google.com/flood-forecasting) (fetched)
- Flood Hub expert mode: virtual gauges are open to agencies, NGOs and researchers. In India, Bangladesh and Brazil, warning and danger levels are set by the official government agency. Google cautions that virtual gauges should not be the sole data source. — [Flood Hub expert mode](https://sites.research.google/gr/floodforecasting/flood-hub-expert-mode) (search snippet)
- Nearing et al. 2024, Nature 627:559-563 (doi 10.1038/s41586-024-07145-1): an LSTM model gives extreme-event reliability (precision/recall/F1) in ungauged basins at up to 5-day lead that is similar to or better than GloFAS nowcasts. It runs operationally in 80+ countries. The search returned no Bangladesh-specific numbers. — [Nature PDF](https://www.nature.com/articles/s41586-024-07145-1.pdf); data and model outputs: [Zenodo 10397664](https://zenodo.org/records/10397664) (18.9 GB, v3, Dec 2023)
- GRRR is distributed through public cloud buckets rather than Zenodo because of its size (stated in a GMD/EGUsphere review exchange). — [egusphere-2026-2283](https://egusphere.copernicus.org/preprints/2026/egusphere-2026-2283/egusphere-2026-2283.pdf) (search snippet)

**Haor-specific ML**
- HaorFloodAlert (arXiv 2605.20167, preprint, not peer reviewed): RF + XGBoost ensemble, leave-one-out CV on 77 Sentinel-1-verified events (2014-2024). Results: accuracy 90.9%, F1 89.2%, AUC 0.939. A modelled upstream Barak signal gives about 36 h lead. In a 10-day live test (May-June 2026), a high-risk alert came about 3 days before the river neared danger level. Labels were checked against "12.3 years of official gauge records". It cites FFWC water-level data for Sunamganj SW269 from old.ffwc.gov.bd, and event labels from FFWC Annual Reports and World Bank GRADE. Code: github.com/shkoli/HaorFloodAlert (licence not stated on the arXiv page). — [arXiv 2605.20167](https://arxiv.org/abs/2605.20167) (fetched)
- Bi-LSTM model at BWDB Muslimpur station (Jhalukhali River, Sunamganj): R² 0.881-0.933 across flood events. — [Sciforum 26376](https://sciforum.net/paper/26376) (search snippet)
- BUET presentation arguing the existing danger levels are set for monsoon floods and proposing separate flash-flood danger levels for NE haor stations (about 40 BWDB WL stations in the region). — found in search; Google Docs link, not opened.

### Inferences
- HaorFloodAlert reaches an AUC (0.939) close to HydroLens's 0.92, but its labels are tied more closely to observations. Reusing its event list and code, if the licence allows, is the cheapest route to observation-based Haor labels. It also points to old.ffwc.gov.bd as a station-series source.
- Google's API would give HydroLens a second independent forecast to show next to GloFAS, which is useful for ensemble agreement. The waitlist is the only blocker. Attribution is required under CC BY 4.0.

### Gaps
- No Bangladesh-station KGE or NSE for GloFAS v4 was found. No Bangladesh-specific Flood Hub skill numbers were found.
- Whether the Flood Hub API exposes Bangladesh's official FFWC danger levels per gauge was not confirmed.

## Q3. Embankments and polders, and better flood extent/depth in the delta (fixes HAND flagging 30-93% of land)

### Takeaway
The BWDB GIS portal publicly serves the base polder layer, which a 2025 World Bank/TU Delft study used. The attribute-rich version, including embankment height, is restricted. No open Zenodo or figshare polder dataset was found. Use the BWDB polder polygons as a mask or downgrade layer on top of HAND.

### Cited Findings
- The World Bank reproducibility package RR_BGD_2025_442 (doi 10.60572/2v4r-5904) on coastal polder protection standards states the base polder shapefile is publicly accessible at the **BWDB GIS portal**: https://gis.bwdb.gov.bd/arcgis/apps/webappviewer/index.html?id=38d89295444d46578cbce6d534b0d17f. The enriched geopackage (`embankment_height`, design height, risk; from the TU Delft Cost of Coastal Adaptation Tool) is restricted and must be requested from the authors (Verschuur, Jafino, Kazi). Code is BSD-3. — [WB Reproducibility catalog 384](https://reproducibility.worldbank.org/catalog/384) (fetched)
- World Bank Data Catalog entry "Flood risk summary of Bangladesh coastal polders" (restricted). — [datacatalog.worldbank.org](https://datacatalog.worldbank.org/int/data/dataset/0066919/flood_risk_summary_of_bangladesh_coastal_polders) (not opened)
- The WARPO National Water Resources Database catalogue lists "BWDB Embankment locations". Access terms are unclear. — [WARPO NWRD catalogue PDF](https://warpo.gov.bd/sites/default/files/files/warpo.portal.gov.bd/files/a30172e4_98e8_4f9b_ab96_b49e6bd2f65e/DatacatalogueNWRD.pdf) (search snippet)
- Context for checking any layer: the Coastal Embankment Project built 108 polders, and later projects added 31 more. — [Springer s12685-022-00301-2](https://link.springer.com/article/10.1007/s12685-022-00301-2) (search snippet)
- Dutch country document "Polders in Bangladesh" (background, maps). — [Batavialand PDF](https://www.batavialand.nl/uploads/documents/country-document-polders-in-bangladesh-web-site-updatad_compressed.pdf) (not opened)

### Inferences
- Effort: low. Pull the polder polygons from the BWDB ArcGIS web app's underlying REST FeatureServer, after checking the terms on the portal. Reclassify HAND inside polders to "protected unless the embankment is breached or overtopped". This cuts false positives across the coastal SW.
- Empirical inundation frequency should beat HAND in the delta. Candidates: Google Inundation History (1999-2020, via the Flood Forecasting resources) or JRC Global Surface Water occurrence (used as the permanent-water mask in the Global Flood Database). Use "observed inundated in X% of flood seasons" in place of HAND thresholds.

### Gaps
- OSM `man_made=dyke` / `embankment=yes` coverage in Bangladesh was not checked (out of budget). It is worth an Overpass query.
- Inland (non-coastal) BWDB flood embankments, such as along the Jamuna and haor submersible embankments, were not confirmed as an open layer.
- I found no Bangladesh-specific study with measured numbers showing that a delta flood-depth method outperforms HAND.

## Q4. Observed flood-extent archives and Haor flash-flood event records for validation

### Takeaway
Free, usable validation sources exist. UNOSAT's satellite-detected water polygons for 2024 events (shapefiles on HDX and in the UNOSAT FloodAI app) and the Global Flood Database (MODIS, 2000-2018, in Earth Engine) need no paid licence. Copernicus GFM (Sentinel-1, global, free) needs a GloFAS/EFAS registration for API access. For Haor, the Mendeley dataset is the canonical event list. HaorFloodAlert reproduces its 77 events in code. DAE crop-damage figures exist only in press reports.

### Cited Findings
**UNOSAT / UNITAR**
- The UNOSAT FloodAI app for Bangladesh offers AI-derived satellite-detected surface water as shapefile downloads and exposure stats as CSV. — [unosat-rm.cern.ch/FloodAI/apps/BGD](https://unosat-rm.cern.ch/FloodAI/apps/BGD)
- HDX datasets: water extents 4-11 July 2024 ([HDX](https://data.humdata.org/m/dataset/satellite-detected-water-extents-between-4-11-july-2024-in-bangladesh)), 16-23 July 2024 ([BTAA record](https://geo.btaa.org/catalog/96465239-838d-49ca-ae18-b2b296c1c9ba)), 28 Aug-4 Sep 2024 (the Feni/Noakhali/Cumilla east flood period), and 1 June 2024 Barisal/Dhaka/Khulna (Cyclone Remal) ([BTAA](https://geo.btaa.org/catalog/38653ca8-d681-4761-9712-b263b90e01de)).
- Feni and Noakhali Pleiades-based impact assessments (29 Aug 2024) are PDFs marked preliminary and not field-validated. — [Disasters Charter Feni](https://disasterscharter.org/documents/10180/26433547/Preliminary-Satellite-derived-Flood-Impact-Assessment-Feni-City-Feni-district-Chattogram-Division-Bangladesh)
- Also: UNDP GeoHub "East Bangladesh floods from August 2024" ([GeoHub](https://geohub.data.undp.org/data/586a5ceb7748a790e910352dbdd5984c)); Dartmouth Flood Observatory 2024 Bangladesh events ([DFO](https://floodobservatory.colorado.edu/Events/2024Events/2024Bangladesh.html)); NASA Disasters activation, Aug 2024 ([NASA](https://disasters.nasa.gov/what-we-do/disasters/disasters-activations/bangladesh-flooding-august-2024)).

**Copernicus GFM (Global Flood Monitoring)**
- Free and open. Every Sentinel-1 scene is processed by three algorithms into an ensemble observed flood extent, with reference water and likelihood layers, delivered within about 8 h of acquisition. Access via WMS-T (free), a download UI, a STAC catalogue, and a REST API (api.gfm.eodc.eu/v2/) that needs a GloFAS/EFAS registration and token. The full Sentinel-1 archive is being reprocessed. — [GloFAS GFM tech info](https://global-flood.emergency.copernicus.eu/technical-information/glofas-gfm); [Accessing GFM data (slides)](https://global-flood.emergency.copernicus.eu/media/events/4/accessing_and_using_gfm_data.pdf); [TU Wien](https://tuwien.at/en/mg/geo/rs/open-data/gfm)
- Annual quality assessment report (2023) with accuracy figures. — [PDF](https://civil-protection-knowledge-network.europa.eu/system/files/2024-12/global-flood-monitoring-annual-product-and-service-quality-assessment-report-2023.pdf) (not opened)
- Fixes: observed-extent validation for 2017 onward (the 2019, 2020, 2022 Sylhet and 2024 events) on one consistent algorithm. Blocker: a free account for the API.

**Global Flood Database (Tellman et al., Nature 2021)**
- 913 events, 2000-2018, MODIS 250 m, with a JRC permanent-water mask. Earth Engine ID `GLOBAL_FLOOD_DB/MODIS_EVENTS/V1`. — [GEE catalog](https://developers.google.com/earth-engine/datasets/catalog/GLOBAL_FLOOD_DB_MODIS_EVENTS_V1). Covers Bangladesh events through 2018 (including 2017). Blocker: a free Earth Engine account (non-commercial).
- A Bangladesh Sentinel-1 flood time series (2017-2021) for index insurance, from Thomas, Tellman et al. Code is in Python and GEE on GitHub. — [OSF tgrx4](https://osf.io/tgrx4/wiki)

**Haor flash-flood event records**
- Mendeley d72ny7rftc: 77 flash-flood and non-flood events, Dec 2014-Oct 2024, Sunamganj/Sylhet haors. Extents were verified by Otsu-thresholded Sentinel-1 change detection plus Sentinel-2 NDWI. v1, July 2026. — [Mendeley](https://data.mendeley.com/datasets/d72ny7rftc/1). Manual download in a browser may work where the automated download failed.
- HaorFloodAlert adds 54 pre-2014 proxy events (131 in total), labelled from FFWC Annual Reports, Islam et al., and World Bank GRADE assessments. — [arXiv 2605.20167](https://arxiv.org/abs/2605.20167)
- DAE Boro damage (press-reported only): April 2022, Sunamganj, local agriculture office put Boro inundated at 5,000 ha in 14 haors, worth Tk 100 crore; farmers said about 20,000 ha. — [Dhaka Tribune](https://www.dhakatribune.com/bangladesh/nation/267718/flash-floods-damage-crops-worth-100c-in-sunamganj). 2026: 30,605 ha submerged across four Sylhet-region districts (19,326 ha in Sunamganj); DAE cited about 13,000 ha in Sunamganj. — [bdnews24](https://bdnews24.com/bangladesh/8b54b1663e58) (search snippet; figures differ by source)

### Inferences
- A validation protocol: for each historical alert day, intersect the predicted susceptible area with GFM (2017 onward) or UNOSAT polygons and report hit rate / false-alarm area per district. For 2000-2018, use the GFD.

### Gaps
- Whether Sen1Floods11 contains a Bangladesh chip was not confirmed (not returned in search). Do not rely on it for Bangladesh.
- No UNOSAT polygons for the 2022 Sylhet floods were checked (out of budget). They are likely on HDX.
- Official DAE flash-flood damage tables for 2017 and 2024 were not found online.

## Q5. Impact-based forecasting and anticipatory action triggers (alignment for HydroLens alerts)

### Takeaway
Bangladesh's flood anticipatory action (UN CERF/WFP/FAO/UNFPA pilot, and the BDRCS/IFRC EAP) for the Jamuna is triggered at **Bahadurabad** when FFWC's 5-day deterministic forecast crosses **Danger Level + 0.85 m**, roughly a 1-in-10-year flood, preceded by a GloFAS-based readiness stage. HydroLens's "2-year GloFAS exceedance" is a much lower bar. Adding a "DL + 0.85 m / 1-in-10-year at Bahadurabad, 5-day" alert tier would match the operational triggers.

### Cited Findings
- 2020 UN pilot design: Stage I readiness tied to flow at Bahadurabad; Stage II activation when FFWC's 5-day lead model forecasts water level at Bahadurabad crossing the Danger Level + 0.85 m. — [Anticipation Hub 2020 pilot report](https://www.anticipation-hub.org/Documents/Research_Reports/Anticipatory_Humanitarian_Action._Pilot_2020_Monsoon_floods_in_Bangladesh.pdf)
- BDRCS EAP (revised 2021, EAP2021BD03): activation trigger is DL + 0.85 m or an equivalent 1-in-10-year return period, 5-day lead, lasting over 3 days, using FFWC's 5-day deterministic forecast, with a readiness stage first. In 2020, readiness from GloFAS v2 gave 8 days of lead instead of the planned 10. GloFAS v3.1 analysis shows 60% of 15-day pre-activations went on to reach the activation trigger. Funding: CHF 15,059 for readiness plus CHF 234,803 pre-allocated for early actions (cash, boat evacuation, early warning). — [ReliefWeb EAP summary](https://reliefweb.int/report/bangladesh/bangladesh-floods-early-action-protocol-summary-eap-number-eap2021bd03)
- June 2020 activation: GloFAS gave over 50% probability of a 1-in-10-year flood lasting at least 3 days, confirmed by FFWC's 5-day forecast. About CHF 230,000 released, more than 16,500 people in 3 districts. — [WMO](https://wmo.int/node/24609)
- July 2024 activation: the FFWC forecast crossed DL + 0.85 m at Bahadurabad. WFP reports activation on 4 July; CERF/UN sources say 11 July (this conflict is unresolved). WFP gave US$43 (BDT 5,000) to 89,560 households (447,800 people). Totals reported vary: US$5.2 M from CERF initially, US$6.2 M to 400,000 people, and about US$8.9 M reaching about 600,000 including partners. — [ReliefWeb WFP July 2024](https://reliefweb.int/report/bangladesh/anticipatory-action-activation-bangladesh-july-2024); [UN Bangladesh](https://bangladesh.un.org/en/273453-un-agencies-provide-62-million-anticipatory-cash-and-assistance-vulnerable-communities-ahead); [CERF release](https://cerf.un.org/sites/default/files/resources/Bangladesh%20news%20release.pdf)

### Inferences
- HydroLens could show a "Jamuna AA trigger watch" panel. Stage I: GloFAS probability of exceeding the 10-year return period at Bahadurabad, 10-15 days ahead. Stage II: observed or forecast WL vs DL + 0.85 m, 5 days ahead, using FFWC data. Label it clearly as informational, not an official trigger.

### Gaps
- No public anticipatory-action trigger was found for Haor flash floods or for 2024 Feni-type flash floods. The FAO-specific 2024 trigger document was not retrieved.

## Items examined and rejected or deprioritised
- **data.gov.bd "Daily Water Levels Data"**: only a link to an FFWC chart. No bulk data.
- **api3.ffwc.gov.bd**: not reachable from this environment (DNS failure). Cannot be verified. Retry from a Bangladesh network.
- **World Bank coastal polder geopackage with embankment heights**: restricted licence. Use the public BWDB GIS base layer instead.
- **Stanford/Global Map "Inland Waters, Bangladesh 2016"**: water bodies only, no embankments, non-commercial terms. Not useful for the HAND fix.
- **GADM v4.1**: no redistribution allowed, and only boundaries. Not needed for flood skill.
- **Nearing et al. Zenodo 10397664**: global research outputs (18.9 GB). Useful only as a benchmark, not operationally. The Flood Forecasting API is the better route.
- **Sen1Floods11**: Bangladesh coverage not confirmed, so not recommended for Bangladesh validation.
- **Press-reported DAE Boro damage**: inconsistent figures (DAE vs farmers vs observers), and several are undated. Use only as qualitative event confirmation.
- **CEMS EWDS GloFAS download**: needs an ECMWF account. The project already prefers FFWC (per prior notes), so not re-examined.
