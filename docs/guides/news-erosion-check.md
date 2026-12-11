# Field check against newspaper erosion reports

Script: `scripts/news_erosion_check.py`. Events: `.data/research/news_check/events.json`, with the article links and publication dates. Results: `.data/research/news_check/summary.json`.

## Sources tried (12 Dec 2026)

| Source | Usable? |
|---|---|
| The Daily Star tag pages (river / Jamuna / Padma erosion) | **Yes.** Dated articles that name unions and villages. 11 events on our reaches, 2018–2026. |
| Friendship "Flood volunteers" (2026-08-12) | One event: Paschim Gabgachi Char, Fulchhari |
| BWDB PDF 19603 | Scanned image with no text layer; would need OCR |
| MoDMR daily situation reports | Scanned Bangla PDFs (OCR needed); only the latest 10 listed on the first page |
| CEGIS service page | Rendered only by JavaScript, nothing readable |
| Practical Action PDF | Access refused (403) |
| BWDB central / division offices | Contacts only (Morphology & Research Circle: se.morphology@bwdb.gov.bd). No data. |
| bangladesh.gov.bd union / upazila lists | Links to local portals only |

Two Daily Star links (Enayetpur 2018, Chowhali 2018) led to a generic page and were dropped.

**Locating the reports.** Places come from the GADM union / upazila polygons (`.data/reference/bamis_admin`), buffered by 1 km. OSM place names covered only 8 of 21 names. Three events fall outside all 18 reaches: Sadarpur is mostly outside (2% overlap), and Khuniagachh and Burirhat on the Teesta are not in the Teesta reach.

## Method

**Fresh hindcast.** For a report in monsoon year T:
- new transects are drawn on the year T−1 masks;
- the v3 score is refitted on backtest cases with targets before T only;
- the U-Net input comes from the model trained on targets up to 2014;
- the result is compared with what the year T mask showed.

**Comparison.** Banks inside the reported union or upazila against the rest of the same reach that year.

## Results (7 reports with banks inside)

| Report | Banks | >50 m retreat on satellite, inside / rest | Score, inside / rest | Inside percentile |
|---|---|---|---|---|
| Purba Naodoba (Zanjira) 2026 | 21 | 14 / 9 % | 20 / 11 % | 70 |
| Sadarpur (Faridpur) 2026 | 3 | 0 / 10 % | 28 / 12 % | 82 |
| Daulatdia (Goalanda) 2024 | 4 | 25 / 30 % | 30 / 18 % | 69 |
| Shibalaya 2019 | 8 | 50 / 26 % | 42 / 30 % | 61 |
| Kalihati + Bhuapur 2019 | 11 | 45 / 76 % | 55 / 44 % | 62 |
| Goalanda (3 unions) 2018 | 7 | 29 / 30 % | 37 / 18 % | 64 |
| Naria 2018 | 36 | 17 / 53 % | 21 / 27 % | 47 |

**Not checkable:**
- No transect landed inside: Char Girish 2026, Fulchhari 2026, Tangail Sadar 2024.
- Outside the reaches: Dhulsunra 2019.
- Nothing to compare against: Kazipur 2020 (all banks inside).

## What it shows

**The score points the right way, weakly.** Reported areas were rated higher than the rest of their reach in 6 of 7 reports (on average around the 65th percentile). With 7 reports that is not statistically firm (sign test p ≈ 0.13), but it is consistent with the backtest.

**News places are too coarse for a metre-level check of the satellite.** The satellite showed more >50 m retreat inside the reported area in only 2 of 7 reports. Three reasons:

- A union or upazila covers kilometres of bank, while a report describes a few hundred metres.
- The reports came from reaches that were eroding everywhere that year (Naria 2018: 53% of the rest of the Shariatpur reach retreated more than 50 m).
- Reports describe the monsoon, while the masks compare December to December.

So this does not show the satellite is wrong. It shows union-level news can't confirm 50 m movements.

## What would make this a real check

**Exact locations.** A village with coordinates, or a GPS photo of the eroded bank, rather than a union name. The app's Citizen Reports page already records GPS-pinned photos.

**Official records by village.** MoDMR daily reports and BWDB division damage reports. These are scanned Bangla PDFs and need OCR with a Bangla language pack before they can be read.
