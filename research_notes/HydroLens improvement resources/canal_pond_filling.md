# Free resources to improve detection and verification of canal, pond and wetland filling in Bangladesh (HydroLens)

Scope note: about 17 search/fetch calls (searches plus fetches of Dhaka Tribune, arXiv TEMPO and the GEE Dynamic World page). "Verified link" means the URL came back in search results or was fetched in this session. Search snippets were not always confirmed against full text, so each finding is flagged with how strongly it is supported. Weaknesses are coded as follows:
- **W1**: about 60% false positives from seasonal drying, dry fields and bare banks
- **W2**: earth fill is hard to see in C-band radar
- **W3**: only about 500 labels
- **W4**: canals narrower than about 30 m cannot be resolved
- **W5**: no 2024-2026 verification layer
- **W6**: no official inventory or legal layer

## Q1. Which free datasets give built-up or building change for Bangladesh in 2024-2026, and at what resolution and accuracy?

### Takeaway
Google Dynamic World is the only free, 10 m, near-real-time product found that covers 2024-2026; its per-image "built" and "water" probabilities run to the present. The other candidates all stop too early or are too coarse for 0.3-100 ha ponds:
- Open Buildings Temporal ends in 2023.
- GHSL 10 m covers 2018 only (2025 is only at 100 m).
- JRC Global Surface Water ends in 2021.
- Microsoft and Overture footprints carry no per-building dates.
- Microsoft TEMPO goes to Q2 2025, but at about 40 m, and Bangladesh time series were not released.

### Cited Findings
- **Dynamic World V1** (GEE `GOOGLE/DYNAMICWORLD/V1`). Fixes W1 and W5.
  - What it is: 10 m, 9 classes (water, trees, grass, flooded_vegetation, crops, shrub_and_scrub, built, bare, snow_and_ice), with a per-class probability band and a `label` band.
  - Coverage: from 27 Jun 2015 to the present ("near-real-time"); the latest image listed was 16 Dec 2026.
  - Licence: CC-BY 4.0, plus a Copernicus attribution notice. No account is needed beyond GEE.
  - Accuracy: the catalog page gives no figures. It advises thresholding the top-1 probability because confidence is low for crops, arid and bare classes. Accuracy is in the 2022 Scientific Data paper (doi:10.1038/s41597-022-01307-4), which was not fetched.
  - Effort: low. Same GEE stack as the current Sentinel-2 features.
  - Source: [GEE catalog](https://developers.google.com/earth-engine/datasets/catalog/GOOGLE_DYNAMICWORLD_V1)
- **Google Open Buildings 2.5D Temporal.** Fixes W5 for 2016-2023 only.
  - What it is: annual layers 2016-2023 covering South Asia. Bands are building presence, fractional count and height. Rasters are at 0.5 m, with 4 m effective resolution.
  - Inputs and licence: derived from Sentinel-2. Licensed CC-BY 4.0 and ODbL. Available in GEE (`GOOGLE/Research/open-buildings-temporal/v1`) and on GCS.
  - Caveats: some years have lower confidence and cloudy areas are less reliable. One localized GEE page says 1 m effective resolution while the English pages say 4 m.
  - Sources: [Google Research](https://sites.research.google/gr/open-buildings/temporal); [GEE catalog](https://developers.google.com/earth-engine/datasets/catalog/GOOGLE_Research_open-buildings-temporal_v1?hl=en); [Google blog](https://blog.google/technology/research/open-buildings-ai-powered-maps-for-a-changing-world/)
- **GHSL GHS-BUILT-S R2023A/P2023A.**
  - Coverage: epochs 1975-2030 at 5-year steps. The 10 m layer exists for 2018 only; 2025 is published at 100 m.
  - Accuracy at 10 m: IoU 0.98 for water, 0.92 for built-up and 0.8 for non-residential. At 100 m, built-up surface error is about 6% of cell area.
  - Verdict: too coarse or too old for 2024-2026 pond verification.
  - Sources: [GEE 10m P2023A](https://developers.google.com/earth-engine/datasets/catalog/JRC_GHSL_P2023A_GHS_BUILT_S_10m?hl=es); [JRC data catalogue](https://data.jrc.ec.europa.eu/dataset/9f06f36f-4b11-47ec-abb0-4f8b7b1d72ea); [Built-up 2025 100 m](https://africa-knowledge-platform.ec.europa.eu/node/37002); [GHSL accuracy paper (NSF PAR)](https://par.nsf.gov/servlets/purl/10542542)
- **Microsoft TEMPO** (arXiv 2511.12104, Nov 2025).
  - What it is: quarterly building density and height from Q1 2018 to Q2 2025; the smoothed TEMPO-PP product covers Q2 2020 to Q2 2025.
  - Inputs and resolution: PlanetScope 4.7 m basemaps plus an Overture prior; predictions at about 37.6 m.
  - Accuracy: F1 0.85 on the full set and 0.88 on the Global South subset, against SpaceNet7-derived labels; 0.96 five-year trend consistency.
  - What was released: only the Q4 2023 global layer at 100 m, plus quarterly series for 5 cities (Nakuru, Guangdong, Guatemala, Bamako, Lusaka), at github.com/microsoft/buildings. Bangladesh is not among them, and no data licence is stated.
  - Source: [arXiv TEMPO](https://arxiv.org/html/2511.12104v1)
- **Microsoft Global ML Building Footprints.** About 1.4B buildings detected from Bing imagery spanning 2014-2024, but no per-country or per-building capture date was found for Bangladesh. — [GitHub](https://github.com/microsoft/globalmlbuildingfootprints); [Mark Litwintschik blog on Sep 2024 release](https://tech.marksblogg.com/microsofts-global-ml-building-footprints.html)
- **Overture buildings.** A conflation of OSM, Esri Community, Microsoft and Google footprints. ML-derived footprints make up most buildings in the Global South. — [Overture docs](https://docs.overturemaps.org/guides/buildings)
- **JRC Global Surface Water v1.4** (30 m Landsat, 1984 to 31 Dec 2021). Its `transition` band has a "Lost permanent" class (value 3), a first-year vs last-year seasonality comparison. Usable as a pre-2022 prior or label source, not for 2024-2026. — [GEE catalog](https://developers.google.com/earth-engine/datasets/catalog/JRC_GSW1_4_GlobalSurfaceWater); [Sentinel Hub readme](https://collections.sentinel-hub.com/global-surface-water/readme.html)

### Inferences
- **Dynamic World as a verification feature (W5) and false-positive filter (W1).** For each flagged polygon, compute:
  - the fraction of post-period images whose top-1 label is "built" or "bare", vs "crops", "grass" or "flooded_vegetation";
  - "water" probability by month across 2+ years.

  A pond turned into crops or grass in the dry season and back to water in the monsoon is seasonal. Persistent "built" or "bare" across a full monsoon is a fill signature. This is a hypothesis with no measured gain yet. Test it on the 500 labels before claiming improvement.
- **Open Buildings Temporal 2016-2023 as a second label source (W3).** Where building presence rises from about 0 to high in a polygon that GSW, or your own pre-period, marked as water, that is a near-certain "filled and built" positive. This can auto-generate extra positive labels for 2016-2023.
- **Unverified in this session, but likely relevant** (check before use):
  - ESA WorldCover (10 m, 2020 and 2021 only)
  - WSF Evolution (ends 2015)
  - Open Buildings v3 polygons (single-date)

### Gaps
- Dynamic World accuracy for the built and water classes in Bangladesh: not fetched.
- Per-building source dates in Overture's `sources` field for Bangladesh: not confirmed.
- I found no free 2024-2026 building-change product at less than 10 m for Bangladesh.

## Q2. What official or legal canal and water-body lists exist, and can they be downloaded?

### Takeaway
I found no downloadable GIS file for:
- RAJUK DAP 2022-2035 water bodies or flood-flow zones
- DNCC or DSCC canal alignments
- Water Body Conservation Act records

What does exist: an LGED ponds and wetlands shapefile on HDX (2018, "Other" licence), Global Map inland waters (2016, non-commercial), named canal lists in news reports, and DAP map sheets as images. To be used as a legal layer, the DAP sheets would need digitizing or a formal RAJUK request.

### Cited Findings
- **HDX "Bangladesh – Waterbodies"** (LGED). Fixes W6 and helps W1 as a prior that a pond existed.
  - Content: wetland and pond shapefiles; the ponds file was last modified 15 Aug 2018. Updated by WFP, MapAction and OCHA.
  - Licence and blockers: "Other". No account needed.
  - Sources: [HDX waterbodies](https://data.humdata.org/dataset/bangladesh-water-bodies); [HDX water courses](https://data.humdata.org/dataset/bangladesh-water-courses); [BTAA record](https://geo.btaa.org/catalog/26f813b8-e3b3-4e2c-87e8-59eb19af09b5)
- **"Inland Waters, Bangladesh, 2016"** (Global Map / ISCGM). Polygon shapefile, free for academic and non-commercial use; redistribution is not allowed without permission. — [Stanford PURL](https://purl.stanford.edu/js773kw6163)
- **RAJUK DAP 2022-2035.**
  - Gazette: notified by SRO No 282-Ain/2022, 23 Aug 2022.
  - Map sheets: on RS mauza base at 1:1980 with a waterbody legend; source data was 2015-17 stereo imagery plus field survey. Found only as a Scribd sheet; no shapefile was found.
  - Source: [Scribd map sheet](https://www.scribd.com/document/702853413/Map)
- **DAP flood-flow shares and River Task Force canals.**
  - A former chief architect wrote that flood-flow areas are about 25% of the DAP area and main flood-flow (development prohibited) about 12%.
  - The same piece says the DAP does not list the canals identified by the River Task Force.
  - Caveat: the article may refer to an earlier DAP version.
  - Source: [Daily Star op-ed](https://www.thedailystar.net/opinion/views/news/the-gaps-dap-how-avoid-urban-flooding-dhaka-3146456)
- **WASA-to-city-corporation canal handover.**
  - On 31 Dec 2020 Dhaka WASA handed 26 canals (about 84.5 km), plus box culverts, to DNCC and DSCC under an MoU.
  - A 2023 report names 13 per corporation:
    - DNCC: Katasur, Hazaribagh, Ibrahimpur, Kallyanpur, Abdullahpur, Ramchandrapur, Bauniya, Dhanmondi, Diabari, Dholaikhal, Rayerbazar, Baishteki, Shahjahanpur
    - DSCC: Jirani, Manda, Meradia, Gojaria, Kasai Bari, Shahjadpur, Sutibhola, Dumney, Bawalia, Rampura, Govindapur, Segunbagicha, Khilgaon-Basabo
  - Counts conflict across sources:
    - one count gives 46 canals (29 DNCC, 17 DSCC);
    - one report says 29 DNCC, of which 15 came from WASA.
  - City corporations also took over 13 canals from RAJUK and BWDB.
  - Sources: [Daily Star 26 canals](https://www.thedailystar.net/frontpage/news/managing-dhakas-26-canals-box-culverts-charge-goes-two-city-corporations-2020449); [Bd-Pratidin list 2023](https://en.bd-pratidin.com/special/2023/07/19/8928); [Daily Star 13 canals from Rajuk/BWDB](https://www.thedailystar.net/city/news/city-corporations-take-over-13-canals-rajuk-bwdb-2033445); [TBS plight of canals](https://www.tbsnews.net/bangladesh/plight-dhakas-canals-how-agencies-failed-protect-our-waterways-951566)
- **Restoration list of 118 waterbodies** (Dhaka Tribune, 14 Nov 2026).
  - Composition: 56 canals (29 DNCC, 27 DSCC) and 62 ponds. Data came from the National River Conservation Commission and the Dhaka district administration.
  - DSCC work under way: Shyampur, Manda, Jirani, Kalunagar.
  - DNCC first phase (10 canals): Kallyanpur, Rupnagar, Baunia, Diabari, Abdullahpur, Ibrahimpur, Baishteki, Katasur, Ramchandrapur, Begunbari.
  - The article gives no map, list file or area figures.
  - Source: [Dhaka Tribune](https://www.dhakatribune.com/bangladesh/dhaka/424589/118-dhaka-waterbodies-set-for-restoration)
- **Encroacher lists and eviction drives.**
  - A state minister said an encroacher list is being prepared and that recovery will follow CS (Cadastral Survey) records and maps.
  - DNCC ran an eviction drive on Katasur canal.
  - Sources: [Financial Express](https://thefinancialexpress.com.bd/national/list-of-canal-encroachers-being-prepared-state-minister); [Dhaka Tribune Katasur](https://www.dhakatribune.com/bangladesh/dhaka/379506/dncc-cracks-down-on-encroachers-with-katasur-canal)
- **Law.** The Playground, Open Spaces, Gardens and Water Bodies Conservation Act 2000 bars filling water bodies or blocking normal flow. Also, RAJUK can refuse permission for filling. — [Daily Star editorial](https://www.thedailystar.net/editorial/news/killing-our-wetlands-1735594); [BELA v Bangladesh 2011 WP 6072/2010 (ADB LPR)](https://lpr.adb.org/sites/default/files/resource/954/bela-v-bangladesh-2011-wp-6072-of-2010.pdf.pdf)

### Inferences
- **Highest-value, lowest-cost legal layer (W6, W4):** hand-digitize the about 56 named Dhaka canals from news lists against OSM waterways and Esri Wayback. Narrow canals become a known vector, so the model checks the corridor rather than relying on 10 m pixels to resolve the canal.
- **Ground truth from eviction drives (W3):** news reports of named canals with eviction drives (Katasur, the Kallyanpur group) give dated, named, legally confirmed encroachment sites. These are ideal held-out positives.
- **CS mauza maps** are the legal baseline the government says it uses. They are not openly online in GIS form (not verified in this session).

### Gaps
- No RAJUK DAP GIS download was found. data.gov.bd, rajuk.gov.bd and dwasa.org.bd were not fetched directly in this session, so a direct site check is still needed.
- District water-body lists (khas jolmohal) and Water Body Act enforcement records were not found online.
- OSM water-feature quality for Dhaka was not assessed. No source found.

## Q3. Are there labelled datasets of filled ponds or wetlands in Bangladesh or South Asia?

### Takeaway
I found no public labelled benchmark of filled or encroached urban ponds in Bangladesh or South Asia. The closest options are:
- **FPCD:** farm-pond change, India, very-high-resolution aerial imagery, on Hugging Face. Useful for annotation protocol and pretraining only.
- **HSRW-CD:** a general water-change preprint of unknown geography.
- **Aggregate loss statistics:** BIP figures for Dhaka, CDA and fisheries counts for Chattogram, BELA data for Khulna. These can serve as area-level validation, not pixel labels.

### Cited Findings
- **FPCD (IIT Bombay).** Bi-temporal binary change labels for farm ponds over 14 years in 17 villages in India; public on Hugging Face. Rural farm ponds and aerial VHR imagery, so transfer to urban Sentinel imagery is weak. — [arXiv 2302.14554](https://ar5iv.labs.arxiv.org/html/2302.14554)
- **HSRW-CD.** A proposed dataset of 2,085 bi-temporal pairs at better than 3 m covering urban waterways, lakes and reservoirs; location not stated. — [arXiv 2511.16143](https://arxiv.org/html/2511.16143v1)
- **Dhaka, BIP 2019 study** (aggregate validation, W3).
  - Headline figure: at least 3,483 acres of water bodies and lowlands filled in the metropolitan area in about 9 years (2010-2019).
  - The BIP framing: central Dhaka's water bodies fell from 9,556 acres (2010) to 6,073 acres (2019), of which about 3,440 acres of flood-flow zones, retention areas and water bodies were lost.
  - Also cited: 22,156 of 100,937 acres lost in the RAJUK area, and 1,072 of 1,879 acres (57%) of flood-flow zones.
  - These figures cover overlapping but different areas; do not treat them as one number.
  - Sources: [Dhaka Tribune](https://www.dhakatribune.com/bangladesh/dhaka/175209/36%25-of-dhaka%E2%80%99s-water-bodies-filled-up-in-9-years); [Bangla Tribune](https://en.banglatribune.com/others/news/42609/%E2%80%98Over-30%25-of-Dhaka%E2%80%99s-water-bodies-filled-up-in-9); [Daily Star](https://www.thedailystar.net/node/3033976); [Prothom Alo](https://en.prothomalo.com/amp/story/bangladesh/livable-dhaka-exists-only-on-paper)
- **Academic Dhaka studies** (Landsat 30 m; context only):
  - Ullah et al. 2023, fringe wetlands with MNDWI — [DU journal](https://journals.du.ac.bd/index.php/dujees/article/download/121/96/211)
  - Hossain et al., 1990-2021 water-body change on GEE with the Water Ratio Index — [Preprints.org](https://www.preprints.org/manuscript/202308.1276); likely published as [Springer s42269-023-01127-5](https://link.springer.com/10.1186/s42269-023-01127-5); author match not confirmed
  - Waterlogging study, 1990/2010/2019 — [PMC10076438](https://pmc.ncbi.nlm.nih.gov/articles/PMC10076438)
  - Malaysian Journal of Geosciences 2025: 15.083 km² of waterbodies lost over 30 years, with built-up growth as the main driver; Academia.edu listing only, not verified
- **Chattogram.**
  - Fisheries office: district water bodies fell from 48,245 (2022) to 43,734 (Apr 2025), a 9.35% drop.
  - CDA: only 2,092 water bodies remain in the city, vs 4,332 in a 1978-84 survey and 4,523 ponds in a 2005 survey.
  - Source: [Prothom Alo](https://en.prothomalo.com/environment/emprj1cv53)
- **Khulna.**
  - BELA (2024): 171 ponds across 31 wards.
  - In 2012 there were about 3,600 public and private water bodies.
  - The Department of Environment says there is no comprehensive record of filled water bodies in Khulna.
  - Source: [Prothom Alo](https://en.prothomalo.com/environment/emprj1cv53)
- A Chittagong deep-learning study of urban water-body transformation appears to be a thesis, not a released dataset. — [run.unl.pt](https://run.unl.pt/bitstreams/7235bc8f-a476-4711-a7a4-9b04c191094e/download)

### Inferences
- **Area-level calibration check:** the Chattogram district count of 48,245 to 43,734 (2022-2025) is within HydroLens's time window. If the model's flagged count or area for Chattogram is wildly different from about 4,500 lost waterbodies, that is a calibration signal. Definitions differ, so treat it as a sanity check only.
- **Weak-label expansion (W3):** combine the GSW "Lost permanent" class (pre-2022), Open Buildings Temporal built-up rise (2016-2023) and the LGED ponds polygons (2018). This yields automatic positives (pond in 2018, built by 2023) and negatives (pond in 2018, still water in Dynamic World 2025 monsoon). It could raise the label count by an order of magnitude cheaply, but expect noise, so keep the 500 hand labels as the held-out test.

### Gaps
- No pixel- or polygon-level public labels of filled urban ponds in Bangladesh were found.
- The BIP 2019 study's maps and shapefiles are not known to be public.

## Q4. What methods have shown measured improvement in separating permanent filling from seasonal drying?

### Takeaway
The strongest quantitative evidence found is for temporal-segmentation change detection such as CCDC: in a coastal wetland study it reached 0.86 unbiased overall accuracy, vs 0.51 for post-classification comparison. Multi-year occurrence, duration and transition metrics, and permanent-vs-seasonal water masks, are the standard tools for W1. None of the sources tested urban pond infilling directly.

### Cited Findings
- **CCDC vs post-classification.** Marais Poitevin, France, 2024 (IJAEOG), Landsat: CCDC change map unbiased overall accuracy 0.86 ± 0.02 vs 0.51 ± 0.03 for post-classification. Loss came mainly from grassland-to-cropland conversion and urbanization. Validation points were interpreted from historical aerial photos plus Landsat temporal profiles. — [DOAJ](https://doaj.org/article/594c3fdd6dc048f4afc567b0e7972ff9)
- **Sentinel-1 permanent vs seasonal water.** A 2026 Remote Sensing paper uses Sentinel-1 VV/VH composites with Random Forest and reports 0.96 accuracy separating permanent from seasonal water. Only snippet-level support. — [MDPI RS 18 01005 PDF](https://mdpi-res.com/d_attachment/remotesensing/remotesensing-18-01005/article_deploy/remotesensing-18-01005.pdf)
- **Permanent/seasonal reference water masks.** Built mainly from Sentinel-2 time series, with Sentinel-1 gap-filling (Martinis et al., ISPRS 2022). — [ISPRS archives](https://isprs-archives.copernicus.org/articles/XLIII-B3-2022/1127/2022/)
- **Time-series metrics** (EGU26 abstract, East Africa). Monthly Sentinel-1/2 stacks feed a 10 m water mask, from which occurrence, duration, wet-spell count and transition frequency are derived; these separate permanent lakes from seasonal floodplains. — [EGU26-16661](https://meetingorganizer.copernicus.org/EGU26/EGU26-16661.html)
- **Sentinel-2 deep learning for wetland change.** DeepLabV3 on Sentinel-2 for marsh-to-water conversion at Blackwater NWR reached 94.3% overall accuracy and 70.4% change IoU on held-out tiles. — via search snippet; [ISPRS Annals X-4-W8-2025](https://isprs-annals.copernicus.org/articles/X-4-W8-2025/187/2026/isprs-annals-X-4-W8-2025-187-2026.pdf) (attribution to this specific PDF not confirmed)

### Inferences
- **Replace or augment "before/after water frequency" with per-hydrological-year features (W1).** Compute for each of the last 3-4 water years:
  - monsoon (Jul-Oct) maximum water fraction;
  - number of wet months.

  The model's current full-year frequency mixes a dry-year pond with a filled pond. A filled pond should show zero monsoon water in 2+ consecutive monsoons; a seasonally drying pond refills every monsoon. This is the direct answer to the "6 in 10 false positives" problem, but it is untested here.
- **Run CCDC on harmonized Sentinel-2 for flagged polygons only (W1).** It is available in GEE as `ee.Algorithms.TemporalSegmentation.Ccdc`. A break that is followed by a stable non-water and non-vegetated regime is the fill signature. Effort: moderate.
- **Earth fill in radar (W2):** a soil-only signal is likely weaker than structural evidence (buildings, walls), because fill becomes visible once construction starts. Dynamic World "built"/"bare" persistence plus Open Buildings would capture that; C-band alone will not.

### Gaps
- No method paper specifically on urban pond infilling vs seasonal drying in South Asia with metrics was found.
- The Biederstadt et al. 2025 reclaimed-wetland paper (Athabasca) was not read.

## Free imagery for narrow canals (W4)

### Cited Findings
- **SEN2SR / ESA OpenSR.**
  - What it is: open models (pip `sen2sr`) that super-resolve all Sentinel-2 bands to 2.5 m, with a radiometric-consistency constraint to the original input.
  - Weaknesses: on SEN2NAIP validation, uncertainty and hallucination are higher in high-texture areas (houses, fine field lines). Third-party (WEO-SAS) metrics against SPOT: hallucination 0.1156, omission 0.189.
  - Status: ESA project ran Jun 2022 - Dec 2025.
  - Sources: [PyPI sen2sr](https://pypi.org/project/sen2sr/); [ESAOpenSR GitHub](https://github.com/ESAOpenSR); [HF WEO-SAS README](https://huggingface.co/WEO-SAS/sen2sr/blob/main/README.md); [ESA Φ-lab project](https://cin.philab.esa.int/databases/projects/towards-explainable-ai-application-to-trustworthy-super-resolution-opensr-robust-accountable-super-resolution-for-sentinel-2-and-beyond); [arXiv 2505.24799 (related SISR/MISR)](https://arxiv.org/pdf/2505.24799)
- **ESA Third Party Missions** (PlanetScope 3-5 m, SkySat).
  - Access: free for non-commercial research after a project proposal is accepted.
  - Eligibility: aimed at scientific users in ESA Member States and European researchers; a Bangladesh-based user is likely ineligible or uncertain.
  - Sources: [ESA news](https://earth.esa.int/eogateway/news/planetscope-and-skysat-data-available-through-esa-s-third-party-missions-programme); [ESA TPM T&Cs](https://earth.esa.int/documents/d/earth-online/esa-third-party-missions-terms-and-conditions); [LPS 2022 slides](https://earth.esa.int/living-planet-symposium-2022-presentations/24.05.Tuesday/Bangkok/1040-1220/B6.02_Third_Party_Missions_VHR_FINAL.pdf)

### Inferences
- **Use SEN2SR for visual triage and digitizing support only, not as model input or evidence of filling.** The hallucination risk is concentrated exactly in dense built texture, which is where encroachment happens.
- **For canals narrower than 30 m, use a vector corridor approach instead of more pixels.** Take OSM or hand-digitized canal centrelines, buffer them, and track mixed-pixel MNDWI/NDBI trends along the corridor plus Dynamic World "built" probability. Verify with Esri Wayback.

### Gaps
- No free, openly licensed sub-5 m time series for Bangladesh covering 2024-2026 was found. Planet NICFI is closed (per brief).

## Examined and rejected (with reasons)
- **GHSL 10 m:** only 2018; the 2025 epoch is 100 m. Too coarse and too old for verification.
- **JRC GSW v1.4:** 30 m and ends 2021. Keep only as a pre-2022 label prior.
- **Microsoft TEMPO:** about 40 m; Bangladesh quarterly series not released; licence unstated.
- **Microsoft Global ML Buildings and Overture:** no per-building capture dates for Bangladesh, so they cannot date filling.
- **ESA TPM PlanetScope/SkySat:** proposal-gated; eligibility aimed at ESA member-state researchers.
- **Stanford/Global Map Inland Waters 2016:** non-commercial, no redistribution, 2016.
- **FPCD:** rural farm ponds on aerial VHR imagery; poor transfer. Use for protocol only.
- **Urban Flood Observations dataset:** flood inundation, not encroachment.
- **Scribd DAP map sheet:** an image, not GIS; Scribd access terms are unclear.
- **Ireland/UK flood zone shapefiles:** irrelevant search noise.
