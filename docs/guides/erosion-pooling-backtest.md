# Erosion: pooling rates with neighbouring transects

Script: `scripts/backtest_erosion_pooling.py`. Data: the 1988–2026 Landsat + Sentinel-2 Jamuna masks, with the same windows, transects and no-look-ahead rules as [jamuna-long-backtest.md](jamuna-long-backtest.md). There are 388 one-year forecasts (Sariakandi 271, Kazipur 117).

**Idea.** A transect's own 5-year rate is noisy. Replace it with the median rate of nearby transects on the same reach (K neighbours each side), or a mix of the two. The forecast multiplier was also allowed to change.

**Honest test.** The variant was chosen on two windows and scored on the third, rotating through all three windows.

| Held-out window | Variant chosen | Chosen error | Half-trend error | No-change error |
|---|---|---|---|---|
| 1993–2002 | shrink, K=5, 25% own | 54.5 m | 55.2 m | 56.3 m |
| 2003–2012 | shrink, K=5, 50% own | 81.4 m | 82.0 m | 83.9 m |
| 2013–2026 | pooled, K=5, factor 0.3 | 58.8 m | 58.2 m | 63.3 m |
| **All** | | **64.4 m** | **64.6 m** | 67.5 m |

The gain over half-trend is 0.17 m, with a 95% bootstrap range of −1.1 to +1.5 m.

**Decision: not deployed.** The gain is far below the noise. The best in-sample variant (63.9 m) would have looked like an improvement, which shows why the held-out check matters. Rate noise is not the main error source. The error is dominated by year-to-year jumps that no history-based rate predicts (bank failures, channel switches) and by water-edge measurement noise. The app keeps half-trend v3.
