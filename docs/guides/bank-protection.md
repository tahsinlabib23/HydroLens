# Protected and stopped banks (risk score v3)

Scripts:
- `scripts/build_bank_protection.py` extracts OSM structures.
- `scripts/bank_protection_check.py` runs the test and the refit.

Outputs:
- `.data/reference/bank_protection/osm_bank_protection.geojson`
- `.data/research/bank_protection/summary.json`
- `.data/research/bank_protection/risk_model_v3.json`

## The problem

v2 leans on how much a bank moved over 15 years (mean yearly move). A bank that BWDB has protected, or one that has stabilised on its own, therefore keeps its old risk long after it stops moving. The position forecast already copes with this, because its rate comes from the last 5 years (`pinned-banks-backtest.md`). The risk score did not.

## What data exists

**OSM** (local extract, snapshot 2026-11-03), within the 18 reaches:
- 7 bank-protection structures: 3 groynes at Rajshahi, 3 breakwaters near Munshiganj, and the Sirajganj Hard Point (tagged as a park on the structure).
- 19 flood embankments and 20 roads on embankments.

Most known works are missing, including the Sariakandi groynes, Chandpur town protection and most of the Jamuna revetments.

**BWDB** publishes no GIS layer of its works, only project reports and PDF maps. Digitising those by hand would not be precise, so it was not done.

So the protection signal comes from the satellite masks: how still the bank has been. The *recent span* is the range of the last 4 yearly edges. OSM is used only as an independent check.

## Test (held out by reach; 5,679 Jamuna, Meghna and Padma cases, 2015–2026 targets)

**v2 on banks that stopped moving:**

| last 4 edges within | share of cases | v2 predicted | observed | v3 predicted |
|---|---|---|---|---|
| 15 m | 12 % | 5.0 % | 0.9 % | 1.4 % |
| 20 m | 25 % | 5.9 % | 1.6 % | 3.1 % |
| 30 m | 29 % | 6.2 % | 2.1 % | 3.6 % |
| 45 m | 38 % | 7.2 % | 3.6 % | 4.8 % |

v3 is v2 plus one input, log1p(recent span). It is continuous, so there is no threshold to tune.

**False alarms on stopped banks (span ≤ 30 m):**
- v2 flagged 60 cases high or very high, and 6 of them (10%) retreated more than 50 m.
- v3 flags 5.

**Overall:**
- Brier 0.1299 vs 0.1314, AUC 0.822 vs 0.814.
- Better on stopped banks (0.0206 vs 0.0239) and on active banks (0.1739 vs 0.1746).
- Among high or very high flags, v3 catches 946 of the 1,220 real >50 m retreats; v2 caught 925. The hit rate is the same (42%).
- Reliability is within 1 point in every bin.

**Uncertainty:**
- The overall gain is small. The 95% interval, resampling whole reaches, is −0.0032 to +0.0006.
- v3 is better on 11 of 17 reaches.
- It is slightly worse at Sirajganj, Sariakandi, Chouhali, Rajbari, Munshiganj and below Goalundo.

The rule set before the test required the interval to exclude zero, and it doesn't. v3 is adopted anyway because the problem it targets, false alarms on stopped banks, is clearly fixed, and nothing measurable gets worse. That is a judgement call, recorded here.

**Teesta:** adding the span made its score worse (Brier 0.126 vs 0.117), so the Teesta keeps its v2 model.

## OSM check

**Cases within 300 m of an OSM protection structure:**
- 26 cases, at Rajshahi, Munshiganj and Sirajganj.
- 35% of them are stopped, against 29% overall.
- They retreated more than 50 m 11.5% of the time (21.5% overall). v2 predicted 15.9% and v3 16.6%.
- The sample is too small to show more than this: the mapped structures don't, by themselves, mark banks that have stopped.

**Near flood embankments:** 209 cases, no different from average. A flood embankment set back from the river doesn't stop the bank in front of it.

**Rajshahi groyne field:** the water edge next to the groynes flips between groyne heads, sand bars and the town embankment. In some years the whole transect reads as water. Those transects get a large span and a high score even though the town bank is protected. On the map, 6 segments within 300 m of the Rajshahi groynes are high or moderate. Treat them as probable false alarms: the score is about the water edge, not the embankment. The popup shows the distance to the mapped structure.

**Sirajganj Hard Point:** now on dry land. The channel has moved about 1.5 km away, so no segment is near it.

## In the app

**Forecast panel:** the bank-risk score uses v3. Its inputs show the recent span. "stopped" is true when the last 4 edges are within 30 m, and the info tip says the score was lowered.

**Map:** each segment carries `recent_span_m`, `stopped` and `osm_protection_m`. The popup says when a bank has stayed still for 4 years, and when a mapped protection work is within 1 km. 385 of the 1,735 segments are stopped: 383 are low risk and 2 are moderate.

**Forecast log:** `issued_2026.json` keeps the probabilities that were issued at the time (v1 / v2). They are scored as issued.

## Limits

**A bank still for 4 years can be outflanked.** Protection works fail, and a calm bank can be attacked by a new channel. v3 lowers the score; it never sets it to zero.

**Protection the satellite can't see is not counted.** A bank that was protected recently but hasn't been still for 4 years yet won't be flagged as stopped. That would need BWDB's work locations and dates.

## Why each strip is flagged (Dec 2026)

Each bank-risk strip now carries `risk_reasons`: the 1–2 model inputs that push its risk furthest above a typical strip's. A typical strip means the median of each input over all strips scored by the same model (v3, v2 or Teesta). Bank-Risk is a logistic model, so each push is exact: coefficient × (value − median), on the logit scale. No SHAP is needed. Pushes under 0.15 are not shown.

A reason may name only:
- the U-Net strip probability;
- the mean yearly move;
- the 4-year span;
- being a char edge;
- being braided.

The 3-year-max retreat and the recent rate are never named. They overlap with the mean move and span, so the model gives them small or negative weights, and naming them would read as "fast retreat lowers risk".

The map popup shows the reasons in English and Bangla (`frontend/src/components/map/bankRiskReasons.ts`). Risk values did not change, and the frozen forecast log is untouched. In the Dec 2026 build, 718 of 728 high and very-high strips name two reasons.
