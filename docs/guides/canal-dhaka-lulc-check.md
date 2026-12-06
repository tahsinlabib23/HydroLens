# Canal model vs World Bank Dhaka land cover (2006 → 2017)

EO4SD-Urban Dhaka LULC VHR maps (World Bank, CC BY 4.0) mark *Inland Water* in 2006 and 2017. Water present in 2006 but gone by 2017 is historical encroachment or drying, mapped independently of our Sentinel-2 labels. The model can't be run on 2006 imagery, so this is a sanity check, not a forecast test (`scripts/check_canal_vs_dhaka_lulc.py`).

**Pixel level.** On each site's latest scan, are the model's high-risk canal-water pixels the ones within 60 m of 2006–2017 water loss?

| Site | Scan | 2006 corridor water lost by 2017 | AUC model risk | AUC low MNDWI | AUC low JRC | AUC high NDBI | Top-10% risk near past loss | Base rate |
|---|---|---|---|---|---|---|---|---|
| Ramchandrapur Khal · Dhaka | 2026-12-01 | 18% | 0.524 | 0.469 | 0.438 | 0.376 | 4.0% | 2.0% |
| Purbachal Expressway Canal · Dhaka (training site) | 2026-12-01 | 35% | 0.973 | 0.575 | 0.907 | 0.043 | 9.6% | 1.0% |
| DND Canal · Demra (training site) | 2026-12-01 | 20% | 0.531 | 0.601 | 0.461 | 0.569 | 7.1% | 7.5% |
| Dholai / Shuvadda khals · Old Dhaka (training site) | 2026-12-01 | 2% | 0.856 | 0.887 | 0.876 | 0.523 | 1.9% | 0.5% |
| Mirpur / Turag canals · Dhaka (training site) | 2026-12-01 | 9% | None | None | None | None | 0.0% | 0.0% |
| Keraniganj canals · Dhaka (training site) | — | skipped: little mapped water in 2006 | | | | | | |

Mean over sites: model 0.721, low MNDWI 0.633, low JRC 0.67, high NDBI 0.378.

**Site level** (5 sites with labels): rank correlation of 2006–2017 mapped loss with our 2018–2026 label loss rate = 0.9; with mean model risk = 0.4.

## Findings (fixed model, 5 Dec 2026)

This run uses the retrained model after the nodata/candidate fix (raw −9999 values had leaked into two features, and pixels already below the water threshold were counted as safe candidates). The first run, on the leaky model, gave model AUC **0.32**: the model ranked past-loss areas as *safest*. That inversion is what exposed the bug.

- With the fix the model ranks past-loss pixels higher than every one-feature baseline on average (0.72 vs low JRC 0.67, low MNDWI 0.63), and the site-level link to mapped loss flips from −0.7 to +0.4.
- Results are uneven: strong at Purbachal and Old Dhaka, near chance at Ramchandrapur and DND. Mirpur has only 3 pixels near past loss, so it can't be scored.
- This is weak evidence: 2006–2017 loss is history, not the future, and only ~480 pixels are near past loss across the five sites. Treat it as a sanity check that the model now points the right way, not as a skill score.
