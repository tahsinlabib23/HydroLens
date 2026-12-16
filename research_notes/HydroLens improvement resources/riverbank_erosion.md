# Riverbank erosion forecasting resources for HydroLens (Jamuna, Padma, Ganges, Meghna, Teesta)

Context: Bank-Risk v3 (logistic model on past retreat plus a mask-patch U-Net, predicting >50 m retreat next year per 250 m segment; AUC 0.822 on held-out reaches, 0.825 on held-out years). Known weaknesses: the model has no information on where the monsoon thalweg or flow runs, no bank-protection layer, no CEGIS forecasts after 2018/19, no flood size for each year, no bank material, and bankline noise of about 21 m (median).

Verification note: "verified" means the page was fetched or came back as a live search result during this session (Dec 2026). The domain web.cegisbd.com failed DNS lookup from this machine (ENOTFOUND) on two tries. It still shows in search indexes, so it may be up and simply unreachable from here. Two OSM Overpass queries failed (one server at capacity, the other returned an empty response). OSM coverage of bank protection is therefore UNVERIFIED.

## Q1. Is there a free dataset of bank protection works (revetments, hard points, groynes, embankments)?

### Takeaway
No ready-made free GIS layer of bank protection on the main rivers turned up. The best free option is to digitise one by hand from (a) the inventory narrative in Oberhagemann et al. 2020, (b) BWDB project lists and (c) layout maps in World Bank RMIP/JRSMP documents. Then use it as a mask or feature, because protected banks are a known source of false positives (see the EWS-RE result below).

### Cited Findings
- Oberhagemann, Haque & Thompson (2020), "A Century of Riverbank Protection and River Training in Bangladesh", *Water* 12(11):3018, open access. It is a narrative review with no coordinates or chainages. It names Jamuna structures that can be located by hand: Sirajganj town protection (Ranigram groyne from the mid-1980s, folded into a hard point built 1996–98 that failed or was rebuilt in 1998, 1999, 2002, 2005–12 and 2013–14); Sailabari groyne (built 1978, failed 2005); 7 FAP-21 permeable spurs at Gaibandha/Kamarjani (1994–96); pilot revetments at Bahadurabad and Guthail; a 5 km revetment at Chauhali (scour 2016–19). It says 18 RCC spurs were built on the Jamuna and 12 were destroyed or partly destroyed within about 20 years, and that more than 45 km of geobag revetment was built in 2004–11 and 2016–18 (ADB projects), with no breakdown by location. Table 2 summarises the major schemes. Effort: medium (manual digitising). No access barrier. — [MDPI Water 12/11/3018](https://mdpi.com/2073-4441/12/11/3018)
- The BWDB ongoing and completed project lists name bank-protection projects by river and upazila, with timelines and costs. They are text listings, not GIS. Some entries have a "Download" link with unclear content. — [BWDB ongoing projects](https://en.bwdb.gov.bd/ongoing-project); [BWDB completed projects](https://en.bwdb.gov.bd/completed-project)
- World Bank River Management Improvement Program (RMIP) Phase 1 environmental assessment (Jamuna right-bank embankment and protection) is a public PDF. Documents of this kind usually contain layout maps that could be georeferenced (not checked page by page). — [WB RMIP EA PDF](https://documents1.worldbank.org/curated/ru/123091468005126145/pdf/Bangladesh-First-Phase-of-the-River-Management-Improvement-Program-Project-environmental-assessment.pdf); [RMIP P149734 disclosure copy](https://ewsdata.rightsindevelopment.org/files/documents/34/WB-P149734_6i4EWga.pdf); [Jamuna River Economic Corridor P172499 ESRS](https://documents1.worldbank.org/curated/en/398091605666233178/pdf/Concept-Environmental-and-Social-Review-Summary-ESRS-Jamuna-River-Economic-Corridor-Development-Program-P172499.pdf)
- The WARPO National Water Resources Database catalogue (March 2013) lists NWRD GIS layers by group. NWRD is usually obtained by request or purchase, so it is probably not free. — [WARPO NWRD catalogue PDF](https://warpo.gov.bd/sites/default/files/files/warpo.portal.gov.bd/files/a30172e4_98e8_4f9b_ab96_b49e6bd2f65e/DatacatalogueNWRD.pdf)
- Why it matters: EWS-RE (BUET, 2025) found hard protection (geobags, CC blocks near Kazipur) in several of its false-positive areas. It also notes that CEGIS forecasts *exclude* protected locations and cohesive banks. — [Frontiers Earth Sci 2025, 10.3389/feart.2025.1570577](https://www.frontiersin.org/articles/10.3389/feart.2025.1570577/full)
- A paper on Brahmaputra–Jamuna bank protection structures and flow slides exists (DOAJ record). It is a possible source of site lists and was not read. — [UiTM/DOAJ record](https://openaccess.library.uitm.edu.my/Record/doaj-592c5586501840aabceecf278a322816)

### Inferences
- A hand-built layer of about 30–60 protected reaches (Sirajganj, Chauhali, Bahadurabad, Guthail, Kazipur, Sailabari, Kamarjani, the Chandpur and Mawa Padma works, Teesta spurs) is a realistic effort of 1–2 days. Revetments also show up clearly in Sentinel-2 or Google imagery as straight, hardened, unvegetated banks with block textures, which helps placement. Use it in two ways: as a binary feature, and as a mask for evaluation. Expect a gain in precision on the false positives along protected banks, not in recall.
- Because hard points fail often (Sirajganj was rebuilt about 5 times), "protected" should lower the risk score, not set it to zero.

### Gaps
- OSM tags (`man_made=groyne`, `embankment=yes`) could not be counted; Overpass failed. Re-run the bbox query by hand (22.9–26.0 N, 89.0–91.0 E).
- No BWDB GIS download or open API for structures was found.

## Q2. Are CEGIS annual erosion predictions public? How accurate are they?

### Takeaway
Yes, as summary reports and press coverage. CEGIS has issued forecasts every year since 2004. The 2026 forecast (Jamuna, Ganges, Padma; 11 sites; about 988 ha) is public. The reported accuracy is site-level and coarse (Jamuna 2025: 4 of 5 forecast sites eroded, plus 2 sites eroded that were not forecast). No public shapefiles were found. Teesta and other medium rivers are still under study and have no validated forecasts.

### Cited Findings
- The CEGIS 2026 summary report PDF and event page are indexed by search, but the host did not resolve from this machine. — [Summary Report 2026 PDF](https://web.cegisbd.com/Documents/EventReports/Summary%20Report_2026_Riverbank%20Erosion%20Prediction.pdf); [CEGIS event page 72](https://web.cegisbd.com/EventData?Evntid=72)
- 2026 forecast: 11 vulnerable sites in 8 districts (7 Jamuna, 3 Ganges, 1 Padma); about 988 ha in total. Jamuna: 460 ha of land and 64 ha of settlement. Ganges: 320 ha and 5 ha. Padma: 135 ha and 4 ha. Named Jamuna sites: Kurigram Sadar, Sundarganj (2), Phulchhari, Roumari, Dewanganj, Kazipur. Ganges: Daulatpur, Sujanagar, near Ishwardi, Pabna Sadar and Kushtia Sadar. Padma: Sadarpur (Faridpur). — [bdnews24, Oct 2026](https://bdnews24.com/bangladesh/mdn5s98nt1)
- 2025 verification: Jamuna, 4 of 5 forecast sites eroded and 2 unforecast sites eroded. Padma, erosion at every forecast site. Ganges, erosion at all sites plus 2 unforecast sites. Actual 2025 losses were 1,137 ha (Jamuna 348 + 70 ha settlement; Ganges 593 + 24; Padma 93 + 9). Method: satellite imagery plus statistical modelling, with high, medium and low classes set at 70%, 50% and 30% erosion probability. Horizon is 1 year, with 2 years planned. CEGIS and BWDB are studying 12 medium rivers (Teesta, Atrai, Gorai, Dhaleshwari), which need years of validation. — [bdnews24](https://bdnews24.com/bangladesh/mdn5s98nt1)
- From 1973 to 2026, about 94,150 ha were lost on the Jamuna, 30,482 ha on the Ganges and 33,885 ha on the Padma. Annual erosion fell from about 9,500 ha a year in the 1990s to about 1,000–1,500 ha a year now. — [bdnews24 via search summary](https://bdnews24.com/bangladesh/mdn5s98nt1)
- An older CEGIS statement put overall accuracy at "approximately 70–80 percent". One year forecast 2,800 ha and about 1,965 ha was observed. — [Daily Star](https://www.thedailystar.net/node/2109245); [TBS](https://www.tbsnews.net/node/100330) (search snippets; the exact year was not confirmed)
- A critique: CEGIS forecasts are "considerably dependent on empirical methods based on satellite images", ignore bars, and leave out protected and cohesive banks. — [Frontiers 2025](https://www.frontiersin.org/articles/10.3389/feart.2025.1570577/full)

### Inferences
- The 11 named 2026 sites can be geocoded to upazila and bank, and added as a "CEGIS 2026" overlay plus a feature or prior. They can also serve as a yearly benchmark: score HydroLens's top-k segments against the CEGIS sites and against the observed 2026 dry-season masks.
- CEGIS's site-level hit rate (about 80%, plus misses) is not comparable to segment AUC. To compare, run HydroLens at site level (for example, did any segment in the site's reach retreat more than 50 m).

### Gaps
- Could not read the 2026 PDF (DNS failure): its accuracy section, maps and per-site polygons.
- No public shapefiles of CEGIS predictions after 2019 were found.

## Q3. Published methods that beat past-retreat persistence for 1-year prediction on braided rivers

### Takeaway
Evidence of gains over persistence is thin. The strongest physically based candidate is BUET's EWS-RE: Delft3D 2D model, GloFAS seasonal peak discharge and satellite-derived bathymetry. It scored 88% overall accuracy in hindcast but 70% in a 2023 field test, and it had no persistence baseline. JamUNet (TU Delft) beat a no-change baseline by only about 5–6% on F1/CSI. Discharge–erosion links are documented for the Jamuna (thresholds of about 45,000–67,000 m³/s), which supports adding a per-year flood-size covariate.

### Cited Findings
- **EWS-RE (Shampa et al., BUET, Frontiers in Earth Science 2025).** Delft3D 2D model over a 250 km Jamuna reach (594×189 grid). Discharge forcing: the 90th-percentile peak from GloFAS-Seasonal (4-month lead) fitted to a historical hydrograph shape. BWDB discharge, water level and sediment 1956–2020; Aricha downstream water level. Bathymetry: a modified ratio method on Feb 2019 Landsat 8 plus BWDB cross-sections (R² 0.756, depths 3–14 m, mean 6.08 m, about 2 m vertical error); bar tops from the Copernicus DEM. Hindcast 2019: overall accuracy 88%, kappa 73.3%. Field test 2023 (81 sites): 70% overall (Aricha 73%, Kazipur 67%, Noonkhawa 71%). Matched all 4 CEGIS right-bank sites for 2019. Data available "on request" only. Effort: high (Delft3D is free, but setup is heavy). — [Frontiers full text](https://www.frontiersin.org/articles/10.3389/feart.2025.1570577/full)
  - The parts worth reusing cheaply are (a) GloFAS seasonal peak discharge as a yearly covariate and (b) the satellite-bathymetry ratio method, to get a *depth proxy* that marks the deep channel next to a bank (the missing "thalweg" signal).
- **JamUNet (Magherini, TU Delft MSc, 2024).** U-Net on JRC Global Surface Water masks: 4 years in, the 5th year predicted, Brahmaputra–Jamuna. Beats the no-change benchmark by about 5–6% on precision, recall, F1 and CSI. Under-predicts erosion and deposition. No code link; reuse of the thesis is restricted. Shows that mask-only deep learning adds little over persistence, which matches HydroLens's own finding. — [TU Delft repository](https://repository.tudelft.nl/record/uuid:38ea0798-dd3d-4be2-b937-b80621957348)
- **Freihardt & Frey (NHESS 2023).** Sentinel-1 GRD time series in GEE, Jamuna, monsoons 2015–2019. Flags vegetated land that turns to sand or water. Erosion can be located "already 1 month after the end of the monsoon", earlier than optical imagery. Code on Zenodo. Free (GEE account needed). — [NHESS 23, 751](https://nhess.copernicus.org/articles/23/751/2023/); [code Zenodo 7252970](https://doi.org/10.5281/zenodo.7252970); [tutorial Zenodo 7249809](https://doi.org/10.5281/zenodo.7249809)
  - Fit to the weakness: monsoon Sentinel-1 water and backscatter composites (Jul–Sep) give the *monsoon* water extent and, through low-backscatter persistence, the location of the active flood channel. Dry-season masks lack this. This is the cheapest test of the "monsoon flow location" hypothesis.
- **Discharge–erosion links on the Jamuna.** Pahlowan & Hossain (ISPRS 2015, Landsat 1977–2014): erosion and accretion stay close to balanced until mean annual maximum discharge reaches about 67,000 m³/s, then diverge. — [ISPRS Archives XL-7-W3/831](https://isprs-archives.copernicus.org/articles/XL-7-W3/831/2015/). An excess shear-stress study (IJRBM 2022) finds bank shear peaks and erosion starts at about 45,000 m³/s, with modelled rates of 38.65–40.57 m/yr. — [T&F 10.1080/15715124.2022.2068561](https://informahealthcare.com/doi/abs/10.1080/15715124.2022.2068561). A KUET ICCESD conference paper: the annual rate rises with peak flood discharge; XGBoost R² 0.82 for its erosion series (aggregate area, not per segment; low detail). — [ICCESD paper 156](https://iccesd.kuet.ac.bd/Papers/156.pdf)
- A mechanism study (eastern Jamuna bank): growing sandbars push flow toward the outer bank during rising stages, which drives erosion. — [Springer s41748-024-00460-7](https://link.springer.com/article/10.1007/s41748-024-00460-7)

### Inferences
- Priority experiments, cheapest first:
  1. Per-year peak discharge (BWDB/FFWC Bahadurabad, Hardinge Bridge, or GloFAS reanalysis) as an interaction with past retreat. This needs year-varying targets, so judge it on the held-out-year AUC.
  2. Features from monsoon Sentinel-1 (2015 onward): fraction of monsoon water within 250–500 m of the bank, and whether the low-backscatter main channel touches the bank segment.
  3. A depth proxy (ratio method on the Sentinel-2 or Landsat blue/green bands) for the dry-season channel next to the bank, as a stand-in for the thalweg.
- None of these has published skill numbers on top of persistence. Treat them as experiments, not proven gains.

### Gaps
- No peer-reviewed study was found that reports 1-year, segment-level AUC or skill on the Jamuna against a persistence baseline.
- SWOT (2023 onward) was not researched in depth here (out of tool budget). It gives water surface elevation and slope, not bathymetry, so it is unlikely to locate the thalweg directly.
- The BRAC University thesis (BiLSTM-GRU, 7 rivers, 1988–2025) was not read for metrics. — [BRACU dspace](https://dspace.bracu.ac.bd/items/8e204fe6-d043-4789-a983-79c1bddef328/full)

## Q4. Reducing bankline noise from wet sandbars and river stage

### Takeaway
No source found reports measured noise reduction from stage-normalised or vegetation-line banklines on these rivers. Generic frameworks exist for propagating uncertainty and setting a level of detection, and the REAL global dataset carries classification error through to erosion rates. The most practical lever is a vegetation-line bankline: the Sentinel-1 "vegetated land to sand or water" logic of Freihardt & Frey, or an NDVI edge in Sentinel-2. It avoids wet-sand and stage effects, but no published noise numbers were found.

### Cited Findings
- REAL dataset (Langhorst & Pavelsky, 2023): global bank erosion from 20 years of Landsat on more than 370,000 km of rivers, with water-classification error carried through. NMAE 42% but bias only 5.8% against 25 independent estimates; median erosion 1.52 m/yr for rivers wider than 150 m. Limits: decadal averages only, rivers wider than 150 m, Landsat occurrence only. Free on Zenodo. — [ESS Open Archive preprint](https://essopenarchive.org/doi/full/10.1002/essoar.10511473.1); [Zenodo 7045008](https://zenodo.org/records/7045008); [ESSD 17, 5615 (2025) on its limits](https://essd.copernicus.org/articles/17/5615/2025/)
- Leonard et al. (2020, ESPL): a spatially distributed probabilistic method for co-registration and digitising error that removes the need for a single level-of-detection threshold and detects smaller changes. Belmont (2019, Earth-Science Reviews) reviews uncertainty in remotely sensed planform change. — [USU wats_facpub/1029](https://digitalcommons.usu.edu/wats_facpub/1029); [bepress Belmont](https://works.bepress.com/patrick_belmont/119/)
- Freihardt & Frey (2023) detect erosion as *vegetated land lost*, which sidesteps the wet-sand versus water ambiguity. — [NHESS 23, 751](https://nhess.copernicus.org/articles/23/751/2023/)

### Inferences
- The fastest test is to compute a vegetation-edge bankline (Sentinel-2 NDVI > ~0.3 edge, or Sentinel-1 VH) on the same stable banks. Compare its dry-season vs December disagreement with the current 21 m median / 29 m mean. Also use per-segment noise (from stable-bank pairs) as a level-of-detection threshold on the >50 m label, which reduces label noise.

### Gaps
- No Bangladesh-specific, quantified evaluation of stage-normalised banklines was found.
- The EGUsphere preprint egusphere-2026-4621 (surfaced on a Landsat migration-uncertainty query) could not be read: the PDF had no extractable text and no landing page was found. Its relevance is unknown.

## Q5. Settlement and people-impact datasets for impact-based warnings

### Takeaway
CEGIS forecasts now give hectares of *settlement* at risk and named facilities (schools, mosques, clinic). That is the most directly usable impact layer. The Freihardt household-survey work comes with data on Zenodo. The "Pixels to People" arXiv paper releases no data.

### Cited Findings
- CEGIS 2026 lists threatened facilities: 2 government primary schools (Gaibandha), 2 mosques (Kurigram), a mosque and a community clinic (Jamalpur), a high school (Kushtia). The settlement hectares for each river are given in Q2. — [bdnews24](https://bdnews24.com/bangladesh/mdn5s98nt1)
- A Freihardt-linked Zenodo record (12 Feb 2023) holds temperature, precipitation, *erosion* and perception data from a household study in Bangladesh (a climate-perception paper, not the NHESS paper). Free. Reusable as household-level erosion exposure data. — [Zenodo 7633448](https://doi.org/10.5281/zenodo.7633448)
- "From Pixels to People" (Rafat et al., arXiv 2510.17198, 2025): SAM ViT-H with a fine-tuned decoder on 500 Google Earth images (Padma, Jamuna, Brahmaputra). Reported mIoU 86.3% / Dice 92.6%, but its Table 2 and conclusion say IoU 0.801, which is internally inconsistent. No dataset or code link; Google Earth imagery licence limits reuse. REJECTED as a data source. — [arXiv 2510.17198](https://arxiv.org/html/2510.17198v1)

### Inferences
- An impact-based warning is feasible without new data: overlay the high-risk segments on building footprints (e.g. Google Open Buildings or Microsoft footprints, not verified in this session) and on the CEGIS-named facilities.

### Gaps
- No open displacement dataset from erosion events (IDMC or DDM) was checked in this session.

---

## Examined and rejected (with reasons)
- **JamUNet (TU Delft 2024)**: gain over persistence only about 5–6%, mask-only (the same blind spot as HydroLens), no code, restricted reuse. Keep as evidence only.
- **Pixels to People (arXiv 2025)**: segmentation, not forecasting; inconsistent metrics; no data release; Google Earth licence.
- **Kalman filter / DSAS bankline projections (EGU24-19149)**: decadal projections (2034/2044); the authors warn they are inaccurate across the Jamuna; no 1-year skill. — [EGU24-19149](https://meetingorganizer.copernicus.org/EGU24/EGU24-19149.html)
- **ICCESD XGBoost/LSTM to 2050 (KUET)**: aggregate area series, conference paper, R² 0.82 not at segment level. Useful only for its discharge-link statement.
- **SpaTempNet (thesai 2025)**: river not identified, multi-decade expansion forecast. — [thesai PDF](https://thesai.org/Downloads/Volume17No7/Paper_74-SpaTempNet_Deep_Spatiotemporal_Forecasting.pdf)
- **WARPO NWRD**: 2013 catalogue; access is normally by request or purchase; not confirmed free.
- **REAL dataset as a model input**: decadal averages, too coarse for 1-year targets. Use only for noise and uncertainty method ideas.
