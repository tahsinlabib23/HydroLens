# Pond spots: confidence tiers and yearly re-checks

Code: `canalwatchai/pond_spots.py`, `scripts/build_pond_loss_layers.py --tiers`, `scripts/recheck_pond_spots.py`.

## Tiers
Precision on hand-checked points (filled or plant-choked in sub-metre images), each point's site held out:

| Tier | Rule | Right / checked | Ordinary points only |
|---|---|---|---|
| Strong | top 5 % of scores | 26 / 36 (72 %) | 18 / 24 |
| Possible | next 15 % | 50 / 130 (38 %) | 29 / 70 |

The combined column also includes the hand-checked spots taken from the map. A map spot is strong when it contains at
least 2 pixels in raw patches at or above the cut-off. The evidence is per point, not per whole spot, and 36 points is a small sample.
Retraining measures the tiers again; tiers measured for another model are not used.

**On the map**, only strong spots show at first; the "Show N weaker" button on the map shows the rest (from 24 Dec 2026).
Nothing is removed from the data. Of 239 spots, 14 are strong, but most are at training places without a page: the three canal places on the site have 50 spots, 2 of them strong (both Ramchandrapur; Arial Beel has 40 weaker and none strong). This lowers false alarms at the cost of hiding real losses until
the button is pressed: at a score cut-off of 85 instead of 62, wrong warnings on the 466 older points fall from 48 % to 34 %, but real
losses found fall from 43 to 23 of 87.

## Yearly re-check
From 1 December, `yearly_refresh.py` (step `ponds`) reads September-November Sentinel-2 and Sentinel-1 at up to 5 points
per spot. Water on at least half the dates in both sensors = `water_back`; in neither = `still_dry`; otherwise `mixed`.

Tested on 166 labelled points the detector flags (`--backtest`):

| Result | Points | Filled | Plant-choked | Not real |
|---|---|---|---|---|
| Water back | 49 | 2 | 26 | 21 |
| Still dry | 87 | 14 | 23 | 50 |
| Mixed | 30 | 5 | 6 | 19 |

So water coming back makes **filling** unlikely (2 of 49), but it does **not** show a false alarm: choked ponds hold
water too. No spot is removed or re-ranked by a re-check.

`recheck_new_evidence` is false when the detector had already read that season's images (the 2026 check of the current
map). The first check on images it had not seen is September-November 2027. The rule has not been tested on a later monsoon.
