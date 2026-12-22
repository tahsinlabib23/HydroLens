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
