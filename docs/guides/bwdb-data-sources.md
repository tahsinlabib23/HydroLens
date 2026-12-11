# BWDB / BIWTA data sources for the erosion model (checked 12 Dec 2026)

## 1. BWDB river cross-section surveys (the most valuable)

**Catalogue:** http://www.hydrology.bwdb.gov.bd/index.php?pagetitle=river_morphology&sub2=223&SUBID=131&id=125. The site's certificate doesn't match its hostname, so it opens in a browser but not with scripts. The stations for our rivers are saved in `.data/research/bwdb_morphology/stations.csv`: station id, river, survey rotation, upazilas, coordinates of both bank ends, first and last survey date.

| River | Stations | Rotation | Records |
|---|---|---|---|
| Brahmaputra-Jamuna (RMJ) | 34 | yearly | 1965–69 to 2025 (".1" lines from 2003–05) |
| Padma (RMP) | 16 | yearly | 1968–69 to 2025 (".1" lines from 2006–08) |
| Lower Meghna (RMML) | 16 | yearly | 1968 / 1992–94 to 2025 |
| Teesta (RMT) | 20 | every 2 years | 1977–78 to 2024 |
| Ganges (Rajshahi) | none listed | | |

- **Coverage:** 62 stations cross our 18 reaches, 2–9 per reach. Padma · Rajshahi has none. RMT1's right-bank coordinate in the catalogue is wrong (about 95 km off).
- **What a survey gives:** a profile across the river, with bed levels and bank positions, every year. That means:
  - surveyed bank positions to check the satellite edges against;
  - where the deep channel runs and how high the banks are, the strongest physical predictors of erosion. Satellites can't see either.
- **Price:** listed on the site's "Rate of Data" page: cross-section data 250 BDT per station per year.
  - All 62 stations for 2015–2025 (the backtest period): about 168,000 BDT.
  - All 62 stations for 2005–2025: about 320,500 BDT.
  - A pilot of 10 stations for 2015–2025: 27,500 BDT.
- **How to order:** register on the site (User Registration), then use the Data Application Form or Manual Data Request. Contact: Hydroinformatics and Flood Forecasting Circle, 72 Green Road, Dhaka; se.pffc@bwdb.gov.bd; +88-02-58151530.

## 2. BWDB ongoing projects

**Page:** https://en.bwdb.gov.bd/ongoing-project (94 projects). Bank-protection projects on our reaches:

**Jamuna**
- Katlamari (Fulchhari) and Gobindi / Holdia (Saghata), 2021–26.
- Jamuna River Sustainable Management-1, Fulchhari and Kalihati, 2024–27.

**Padma**
- Left bank below the Padma Bridge, Louhajang and Tongibari, 2021–26.
- Mazhirghat zero point, Zanjira, 2023–27.

**Meghna**
- Daulatkhan and Bhola Sadar, 2021–27.
- Ramgati / Kamalnagar, 2021–26.
- Chandpur city, 2023–27.

**The project PDFs** are phone scans with no text layer, but they can be read visually. For example, project 336 (Katlamari) gives its works by **BRE chainage**:
- Katlamari: km 75.49–76.74, about 1.3 km of geo-bag and concrete-block protection.
- Gobindi–Munshirhat: around km 83.2–85.8.
- Holdia: km 92.42–98.17.

Placing these on the map needs the BRE kilometre-post positions, which BWDB's design circles hold but aren't published.

## 3. BIWTA "General River Notices"

**Page:** https://biwta.gov.bd/pages/static-pages/6922dce7933eb65569e12a6f. It loads, but showed only an empty notices page with no charts or depth data.
