"""Half-trend bank-line forecast (v3) helpers."""
from __future__ import annotations

import numpy as np
import pytest

from canalwatchai import bank_forecast as bf


def test_constants_match_backtest_calibration():
    assert bf.HALF_TREND_FACTOR == 0.5
    assert bf.BAND_Z90 > bf.BAND_Z50 > 0


def test_recent_median_rate_recovers_linear_rate():
    t = np.arange(2015.0, 2026.0)          # yearly edges
    y = 100.0 + 40.0 * (t - t[0])           # 40 m/yr
    rate, note = bf._recent_median_rate(t, y)
    assert rate == pytest.approx(40.0)
    assert "edges" in note


def test_recent_median_rate_uses_only_recent_window():
    t = np.arange(2000.0, 2026.0)
    y = np.where(t < 2020, 10.0 * (t - 2000), 200.0 - 30.0 * (t - 2020))  # direction flips in 2020
    rate, _ = bf._recent_median_rate(t, y)  # last 5 years: only the retreat
    assert rate < 0


def test_recent_median_rate_robust_to_one_outlier():
    t = np.arange(2019.0, 2026.0)
    y = 20.0 * (t - t[0])
    y[3] += 500.0
    rate, _ = bf._recent_median_rate(t, y)
    assert rate == pytest.approx(20.0, abs=5.0)


@pytest.mark.parametrize("t", [np.array([2024.0, 2025.0]), np.array([2025.0, 2025.3, 2025.6, 2025.9])])
def test_recent_median_rate_falls_back_to_no_change(t):
    rate, note = bf._recent_median_rate(t, np.arange(len(t), dtype=float))
    assert rate == 0.0
    assert "no-change" in note


def test_half_trend_backtest_beats_no_change_on_steady_migration():
    t = np.arange(2010.0, 2026.0)
    y = 30.0 * (t - t[0])
    out = bf._half_trend_backtest(t, y)
    assert out["status"] == "available"
    assert out["mae_m"] < out["baseline_mae_m"]
    assert out["skill_vs_baseline_pct"] > 0
    assert 0 <= out["coverage_90_pct"] <= 100


def test_half_trend_backtest_flags_short_history():
    out = bf._half_trend_backtest(np.array([2024.0, 2025.0, 2026.0]), np.array([0.0, 1.0, 2.0]))
    assert out["status"] == "insufficient_history"
    assert out["mae_m"] is None


def test_norm_cdf():
    assert bf._norm_cdf(0.0) == pytest.approx(0.5)
    assert bf._norm_cdf(1.645) == pytest.approx(0.95, abs=1e-3)


def test_recent_max_retreat_risk_flags_very_active_annual():
    t = np.array([2020.0, 2021.0, 2022.0, 2023.0, 2024.0, 2025.0])
    y = np.array([100.0, 105.0, 110.0, 185.0, 195.0, 200.0])  # +75 m jump in 2023 (within last 3 years)
    out = bf._recent_max_retreat_risk(t, y)
    assert out["status"] == "available"
    assert out["level"] == "very_active"
    assert out["recently_active"] is True
    assert out["max_3yr_retreat_m"] == 75.0
    assert out["year_steps_used"] == 3


def test_recent_max_retreat_risk_handles_monthly_series():
    # Monthly samples across 2022..2025 with a 35 m annual retreat between end-2024 and end-2025
    t = np.array([2022.04, 2022.95, 2023.50, 2023.95, 2024.50, 2024.95, 2025.50, 2025.95])
    y = np.array([100.0, 102.0, 104.0, 112.0, 115.0, 120.0, 130.0, 155.0])
    out = bf._recent_max_retreat_risk(t, y)
    assert out["status"] == "available"
    assert out["level"] == "active"
    assert out["recently_active"] is True
    assert out["max_3yr_retreat_m"] == 35.0


def test_recent_max_retreat_risk_quiet_or_accreting():
    t = np.array([2021.0, 2022.0, 2023.0, 2024.0, 2025.0])
    y = np.array([200.0, 190.0, 185.0, 180.0, 175.0])  # accreting (negative shifts)
    out = bf._recent_max_retreat_risk(t, y)
    assert out["status"] == "available"
    assert out["level"] == "quiet"
    assert out["recently_active"] is False
    assert out["max_3yr_retreat_m"] == 0.0


def test_combined_bank_risk_monotone_and_river_gated(monkeypatch):
    import numpy as np
    from canalwatchai import bank_forecast as bf

    t = np.arange(2012.95, 2027.0, 1.0)
    quiet = np.full(t.size, 500.0)
    active = 500.0 + np.cumsum(np.r_[0, np.full(t.size - 1, 80.0)])
    region = {"id": "x", "river": "jamuna"}
    monkeypatch.setattr(bf, "_unet_strip_probability", lambda *a: 0.6)
    lo = bf._combined_bank_risk(region, [[0, 0], [0, 1]], t, quiet, 0.0, 0.0, 5000.0)
    hi = bf._combined_bank_risk(region, [[0, 0], [0, 1]], t, active, 80.0, 80.0, 5000.0)
    assert lo["stopped"] and not hi["stopped"] and lo["inputs"]["recent_span_m"] == 0.0
    assert lo["status"] == hi["status"] == "available"
    assert hi["p_retreat_gt50m_pct"] > lo["p_retreat_gt50m_pct"]
    assert 0 < lo["p_retreat_gt50m_pct"] < 100
    assert bf._combined_bank_risk({"id": "x", "river": "brahmaputra"}, [[0, 0], [0, 1]], t, quiet, 0.0, 0.0, 5000.0)["status"] == "not_available"
    tees = bf._combined_bank_risk({"id": "x", "river": "teesta"}, [[0, 0], [0, 1]], t, active, 80.0, 80.0, 5000.0)
    assert tees["status"] == "available" and tees["skill"]["weak"]
    # v2: braided banks and char edges carry their own (higher) base risk
    args = (20.0, 0.3, 5.0, 30.0, "jamuna")
    assert bf.combined_risk_probability(*args, char=True) > bf.combined_risk_probability(*args)
    assert bf.combined_risk_probability(*args, braided=True) > bf.combined_risk_probability(*args)
    # v3: a bank whose last 4 yearly edges stayed within a few metres (protected / stopped) scores lower than one
    # with the same history that is still moving; without the span the v2 coefficients are used unchanged
    still = bf.combined_risk_probability(*args, recent_span_m=5.0)
    moving = bf.combined_risk_probability(*args, recent_span_m=200.0)
    assert still < moving
    v2 = bf.combined_risk_probability(*args)
    import math
    x = (math.log1p(20.0), math.log(0.3 / 0.7), math.log1p(5.0), math.log1p(30.0), 0, 0, 0, 0)
    z = bf.RISK_MODEL_V2["intercept"] + sum(c * v for c, v in zip(bf.RISK_MODEL_V2["coef"], x))
    assert abs(v2 - 1 / (1 + math.exp(-z))) < 1e-12
    # the Teesta ignores the span (it made the Teesta score worse)
    assert bf.combined_risk_probability(20.0, 0.3, 5.0, 30.0, "teesta", recent_span_m=5.0) == \
        bf.combined_risk_probability(20.0, 0.3, 5.0, 30.0, "teesta")
    assert bf.recent_span([0, 100, 110, 105, 112]) == 12.0 and bf.recent_span([1, 2, 3]) is None


def test_risk_features_match_probability_and_reasons_name_the_big_pushes():
    # refactor guard: probability from risk_features + model equals the stored v3 formula
    key, names, x = bf.risk_features(120.0, 0.6, 30.0, 80.0, "jamuna", braided=False, char=True, recent_span_m=200.0)
    assert key == "v3" and names[-1] == "span" and len(x) == len(bf.RISK_MODEL["coef"])
    z = bf.RISK_MODEL["intercept"] + sum(c * v for c, v in zip(bf.RISK_MODEL["coef"], x))
    assert bf.combined_risk_probability(120.0, 0.6, 30.0, 80.0, "jamuna", char=True, recent_span_m=200.0) == pytest.approx(1 / (1 + np.exp(-z)))
    assert bf.risk_features(1, 0.5, 1, 1, "teesta")[0] == "teesta"
    assert bf.risk_features(1, 0.5, 1, 1, "padma")[0] == "v2"

    # typical bank: quiet, not a char; this one: char, moved 200 m in 4 years
    _, _, ref_x = bf.risk_features(20.0, 0.2, 2.0, 15.0, "jamuna", recent_span_m=20.0)
    ref = dict(zip(names, ref_x))
    reasons = bf.risk_reasons(key, names, x, ref)
    keys = [r["key"] for r in reasons]
    assert len(reasons) == 2 and reasons[0]["logit"] >= reasons[1]["logit"] >= bf.REASON_MIN_LOGIT
    assert set(keys) <= set(bf.REASON_FEATURES)
    assert "max3" not in keys and "rate" not in keys       # overlapping features with misleading signs never named
    # a bank identical to the typical one has no reasons
    assert bf.risk_reasons(key, names, ref_x, ref) == []
