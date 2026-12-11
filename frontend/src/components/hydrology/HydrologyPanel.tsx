import { useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Activity, CloudRain, Compass, GitBranch, Mountain, TrendingUp } from 'lucide-react';
import { api } from '../../api/client';
import type { BankShiftForecastResponse, ModuleId, RegionItem, WaterHistoryResponse } from '../../types/canalwatch';
import { InfoTip } from '../common/InfoTip';
import { ChirpsRainfallCard } from './ChirpsRainfallCard';
import { ForecastSuiteCards } from './ForecastSuiteCards';

interface HydrologyPanelProps {
  region: RegionItem | null;
  activeModule: ModuleId;
  transectCoords: Array<[number, number]>;
  osmScenarioCoord: [number, number] | null;
  onStartDrawTransect: () => void;
  onClearTransect: () => void;
  onForecastReady: (horizons: Array<any>) => void;
  onStartDrawOsmScenario: () => void;
  onClearOsmScenario: () => void;
  onOsmScenarioResult: (result: any) => void;
}

export function HydrologyPanel({
  region,
  activeModule,
  transectCoords,
  osmScenarioCoord,
  onStartDrawTransect,
  onClearTransect,
  onForecastReady,
  onStartDrawOsmScenario,
  onClearOsmScenario,
  onOsmScenarioResult,
}: HydrologyPanelProps) {
  const [waterHistory, setWaterHistory] = useState<WaterHistoryResponse | null>(null);
  const [weather, setWeather] = useState<any>(null);
  const [weatherError, setWeatherError] = useState(false);
  const [terrain, setTerrain] = useState<any>(null);
  const [soil, setSoil] = useState<any>(null);
  const [osmSummary, setOsmSummary] = useState<any>(null);
  const [forecast, setForecast] = useState<BankShiftForecastResponse | null>(null);
  const [forecastLoading, setForecastLoading] = useState(false);
  const [forecastError, setForecastError] = useState<string | null>(null);
  const [scenarioResult, setScenarioResult] = useState<any>(null);
  const [scenarioLoading, setScenarioLoading] = useState(false);
  const [scenarioError, setScenarioError] = useState<string | null>(null);

  useEffect(() => {
    if (!region) return;
    setWaterHistory(null);
    setWeather(null);
    setWeatherError(false);
    setTerrain(null);
    setSoil(null);
    setOsmSummary(null);
    setForecast(null);
    setScenarioResult(null);
    api.getWaterHistory(region.id).then(setWaterHistory).catch(() => {});
    api.getWeather(region.id)
      .then((data) => {
        setWeather(data);
        setWeatherError(false);
      })
      .catch(() => {
        setWeather(null);
        setWeatherError(true);
      });
    api.getTerrain(region.id).then(setTerrain).catch(() => {});
    api.getSoil(region.id).then(setSoil).catch(() => {});
    api.getOsmWaterwaysSummary(region.id).then(setOsmSummary).catch(() => {});
  }, [region]);

  const handleRunForecast = async () => {
    if (!region || transectCoords.length !== 2) return;
    setForecastLoading(true);
    setForecastError(null);
    try {
      const res = await api.runBankShiftForecast(
        region.id,
        [transectCoords[0], transectCoords[1]],
        `${region.label} transect`
      );
      setForecast(res);
      if (res.horizons) onForecastReady(res.horizons);
    } catch (err: any) {
      setForecastError(err.message || 'Riverbank erosion forecast failed.');
    } finally {
      setForecastLoading(false);
    }
  };

  const handleRunOsmScenario = async () => {
    if (!region || !osmScenarioCoord) return;
    setScenarioLoading(true);
    setScenarioError(null);
    try {
      const res = await api.runOsmConnectivityScenario(region.id, osmScenarioCoord[0], osmScenarioCoord[1]);
      setScenarioResult(res);
      onOsmScenarioResult(res);
    } catch (err: any) {
      setScenarioError(err.message || 'Blockage test failed.');
    } finally {
      setScenarioLoading(false);
    }
  };

  const annualData = (waterHistory?.annual_history || [])
    .filter((pt) => pt.water_share_of_observed_percent != null)
    .map((pt) => ({
      year: pt.period,
      waterPct: Number(Number(pt.water_share_of_observed_percent).toFixed(1)),
    }));

  return (
    <div className="space-y-5">
      {/* Quick-Glance Site Vitals Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-emerald-950/10 rounded-2xl p-4 shadow-sm space-y-1">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-700">
            <CloudRain className="w-4 h-4 text-brand-600" />
            Today&apos;s Weather
          </div>
          <div className="text-xl font-extrabold text-slate-900">
            {weather?.current?.temperature_2m != null
              ? `${weather.current.temperature_2m}°C`
              : weatherError
                ? 'Unavailable'
                : '—'}
          </div>
          <div className="text-[11px] text-slate-500">
            {weatherError
              ? 'Live weather temporarily offline.'
              : `Next 24h rain: ${weather?.next_24h_precipitation_mm ?? '—'} mm (${weather?.next_24h_max_precipitation_probability_percent ?? '—'}% chance)`}
          </div>
        </div>

        <div className="bg-white border border-emerald-950/10 rounded-2xl p-4 shadow-sm space-y-1">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-700">
            <Activity className="w-4 h-4 text-canal-600" />
            Mapped Rivers &amp; Canals
          </div>
          <div className="text-xl font-extrabold text-slate-900">
            {osmSummary?.mapped_length_km != null ? `${Number(osmSummary.mapped_length_km).toFixed(1)} km` : '—'}
          </div>
          <div className="text-[11px] text-slate-500">
            {osmSummary?.feature_count ?? 0} mapped channels · {osmSummary?.topology?.connected_components ?? '—'} network(s)
          </div>
        </div>

        <div className="bg-white border border-emerald-950/10 rounded-2xl p-4 shadow-sm space-y-1">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-700">
            <Mountain className="w-4 h-4 text-emerald-700" />
            Ground Elevation
            <InfoTip text="Copernicus 30 m Digital Elevation Model height above sea level." />
          </div>
          <div className="text-xl font-extrabold text-slate-900">
            {terrain?.elevation?.median_m != null ? `${Number(terrain.elevation.median_m).toFixed(1)} m` : '—'}
          </div>
          <div className="text-[11px] text-slate-500">
            Height variation:{' '}
            {terrain?.elevation?.p90_minus_p10_relief_m != null
              ? `${Number(terrain.elevation.p90_minus_p10_relief_m).toFixed(1)} m`
              : '—'}
          </div>
        </div>

        <div className="bg-white border border-emerald-950/10 rounded-2xl p-4 shadow-sm space-y-1">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-700">
            <Compass className="w-4 h-4 text-amber-700" />
            Topsoil Clay Content
            <InfoTip text="ISRIC SoilGrids 250 m topsoil clay fraction (0–5 cm). Lower clay means looser soil that erodes faster." />
          </div>
          <div className="text-xl font-extrabold text-slate-900">
            {soil?.layers?.clay?.spatial_median != null
              ? `${Number(soil.layers.clay.spatial_median).toFixed(0)} ${soil.layers.clay.units || '%'}`
              : '—'}
          </div>
          <div className="text-[11px] text-slate-500">
            Organic carbon: {soil?.layers?.soc?.spatial_median != null ? `${Number(soil.layers.soc.spatial_median).toFixed(1)} g/kg` : '—'}
          </div>
        </div>
      </div>

      {/* Nationwide 14-Day Flood Risk + Canal Filling & Choking Prediction Cards */}
      <ForecastSuiteCards region={region} activeModule={activeModule} />

      {/* Primary Interactive Tool: Erosion Forecaster OR Canal Blockage Simulator */}
      {activeModule === 'charlife' ? (
        <div className="bg-white border border-emerald-950/10 rounded-2xl p-5 shadow-sm space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-orange-100 text-char-600 grid place-items-center shrink-0">
                <TrendingUp className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 inline-flex items-center gap-1.5">
                  Riverbank Erosion Forecaster (90 Days – 3 Years)
                  <InfoTip text="Combines 40-year satellite bankline history with 5 km CHIRPS rainfall, SoilGrids clay cohesion, and GloFAS water drawdown." />
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  <strong>Step 1:</strong> Click <em>Draw line on map</em> and click from water to land across a riverbank ·{' '}
                  <strong>Step 2:</strong> Click <em>Predict Erosion</em>.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={onStartDrawTransect}
                className="px-3.5 py-2 rounded-xl border border-char-500 text-char-700 bg-orange-50 text-xs font-bold hover:bg-orange-100 inline-flex items-center gap-1.5"
              >
                <Compass className="w-3.5 h-3.5" />
                Draw line on map
              </button>
              <button
                type="button"
                disabled={transectCoords.length !== 2 || forecastLoading}
                onClick={handleRunForecast}
                className="px-4 py-2 rounded-xl bg-brand-600 text-white text-xs font-bold hover:bg-brand-700 disabled:opacity-45 shadow-sm"
              >
                {forecastLoading ? 'Predicting…' : 'Predict Erosion'}
              </button>
              {transectCoords.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    onClearTransect();
                    setForecast(null);
                  }}
                  className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          {transectCoords.length > 0 && (
            <div className="text-xs text-slate-600 bg-slate-50 px-3 py-2 rounded-xl font-mono border border-slate-200/70">
              Line points: {transectCoords.map((c) => `${c[1].toFixed(4)}°N, ${c[0].toFixed(4)}°E`).join('  →  ')}
            </div>
          )}

          {forecastError && (
            <div className="text-xs px-3 py-2 rounded-xl bg-red-50 border border-red-200 text-red-800">{forecastError}</div>
          )}

          {(forecast as any)?.monsoon_covariate?.applied_to_forecast === false && (
            <div className="text-[11px] text-slate-600">
              <strong>Context only:</strong> these rain, soil and river-drop factors are shown for reference. They are not applied
              to the forecast, because their weights were never fitted or backtested. The forecast uses the half-trend method
              chosen by the 1988–2026 Jamuna backtest.
            </div>
          )}
          {(forecast as any)?.monsoon_covariate && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
              <div className="p-3 rounded-xl bg-sky-50/70 border border-sky-200/80">
                <div className="text-[10px] font-bold uppercase text-sky-800 inline-flex items-center gap-1">
                  Live Rainfall &amp; Soil API
                  <InfoTip text="Uses live 7-day forecast rain + soil moisture API. Cached CHIRPS >14 days old is shown as historical context only." />
                </div>
                <div className="font-extrabold text-slate-900 mt-0.5">
                  {!(forecast as any).monsoon_covariate.chirps_is_stale && (forecast as any).monsoon_covariate.chirps_mean_mm_day != null
                    ? `${(forecast as any).monsoon_covariate.chirps_mean_mm_day} mm/d`
                    : (forecast as any).monsoon_covariate.rain_7d_forecast_mm != null
                      ? `${(forecast as any).monsoon_covariate.rain_7d_forecast_mm} mm (7d fcst)`
                      : (forecast as any).monsoon_covariate.imerg_7d_rainfall_mm != null
                        ? `${(forecast as any).monsoon_covariate.imerg_7d_rainfall_mm} mm (7d)`
                        : 'Cached N/A'}
                </div>
                <div className="text-[10px] text-slate-500">
                  {(forecast as any).monsoon_covariate.chirps_is_stale && (forecast as any).monsoon_covariate.chirps_latest_date_utc
                    ? `API ${(forecast as any).monsoon_covariate.soil_saturation_api_mm ?? 0} mm · CHIRPS: ${(forecast as any).monsoon_covariate.chirps_latest_date_utc} (historical)`
                    : (forecast as any).monsoon_covariate.chirps_total_mm != null
                      ? `${(forecast as any).monsoon_covariate.chirps_total_mm} mm (${(forecast as any).monsoon_covariate.chirps_days_used}d)`
                      : (forecast as any).monsoon_covariate.rainfall_source || 'Rainfall driver'}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200/80">
                <div className="text-[10px] font-bold uppercase text-amber-800 inline-flex items-center gap-1">
                  Bank Soil Weakness
                  <InfoTip text="ISRIC SoilGrids (250 m): sand/clay texture factor (uncalibrated heuristic)." />
                </div>
                <div className="font-extrabold text-slate-900 mt-0.5">
                  {(forecast as any).monsoon_covariate.soil_erodibility_factor != null
                    ? `${(forecast as any).monsoon_covariate.soil_erodibility_factor}×`
                    : '1.0×'}
                </div>
                <div className="text-[10px] text-slate-500">
                  {(forecast as any).monsoon_covariate.soil_sand_median != null
                    ? `Sand ${(forecast as any).monsoon_covariate.soil_sand_median}% / Clay ${(forecast as any).monsoon_covariate.soil_clay_median}% (ratio ${(forecast as any).monsoon_covariate.soil_sand_clay_ratio}, uncalibrated)`
                    : (forecast as any).monsoon_covariate.soil_sand_clay_ratio != null
                      ? `Non-Clay Texture Proxy (Uncalibrated) · ${(forecast as any).monsoon_covariate.soil_sand_clay_ratio}`
                      : '250 m bank texture'}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-cyan-50/70 border border-cyan-200/80">
                <div className="text-[10px] font-bold uppercase text-cyan-800 inline-flex items-center gap-1">
                  Post-Flood Water Drop
                  <InfoTip text="Rapid river drop (GloFAS dQ/dt) leaves soaked sandy banks unsupported and triggers slumping." />
                </div>
                <div className="font-extrabold text-slate-900 mt-0.5">
                  {(forecast as any).monsoon_covariate.glofas_max_5d_drawdown_pct != null
                    ? `-${(forecast as any).monsoon_covariate.glofas_max_5d_drawdown_pct}% (5d)`
                    : 'Standby'}
                </div>
                <div className="text-[10px] text-slate-500">
                  {(forecast as any).monsoon_covariate.glofas_peak_discharge_m3s != null
                    ? `Peak ${Number((forecast as any).monsoon_covariate.glofas_peak_discharge_m3s).toLocaleString()} m³/s`
                    : 'Post-peak slump factor'}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200/80">
                <div className="text-[10px] font-bold uppercase text-emerald-800 inline-flex items-center gap-1">
                  {(forecast as any).monsoon_covariate.applied_to_forecast === false ? 'Combined Factor (not applied)' : 'Combined Erosion Factor'}
                  <InfoTip text={(forecast as any).monsoon_covariate.applied_to_forecast === false
                    ? 'Heuristic multi-driver factor, shown for context only. It does not change the forecast.'
                    : 'Multi-driver scaling factor applied to the 90-day riverbank displacement forecast.'} />
                </div>
                <div className="font-extrabold text-slate-900 mt-0.5">
                  {(forecast as any).monsoon_covariate.combined_90d_multiplier}×
                </div>
                <div className="text-[10px] text-slate-500">
                  {String((forecast as any).monsoon_covariate.season_phase || '').replaceAll('_', ' ')}
                </div>
              </div>
            </div>
          )}

          {(() => {
            const ru = (forecast as any)?.radar_november_update;
            if (!ru || !ru.status) return null;
            if (ru.status !== 'available') {
              return ru.notice ? (
                <div className="text-[11px] text-slate-500 p-2 rounded-lg bg-slate-50 border border-slate-200">
                  November radar bankline: {ru.notice}
                </div>
              ) : null;
            }
            const cut = ru.direction === 'retreat_toward_land';
            return (
              <div className={`p-3 rounded-xl border text-xs space-y-1 ${cut ? 'bg-amber-50 border-amber-200' : 'bg-slate-50 border-slate-200'}`}>
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="text-[10px] font-bold uppercase text-slate-500">Bank after this monsoon (Sentinel-1 radar)</span>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${cut ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}`}>
                    {cut ? `${Math.abs(ru.change_since_last_optical_m)} m cut since last optical bank`
                      : ru.direction === 'accretion_toward_water' ? `${Math.abs(ru.change_since_last_optical_m)} m built out` : 'No clear change'}
                  </span>
                </div>
                <div className="text-[11px] text-slate-700">
                  Bank at <strong>{ru.position_m} m</strong> along the transect ({ru.window}, {ru.scenes} radar scenes);
                  last optical bank {forecast?.last_observed_position_m} m ({forecast?.last_observed_period}).
                </div>
                <div className="text-[10px] text-slate-500">
                  Backtest: {ru.skill?.mae_radar_m} m mean error vs {ru.skill?.mae_half_trend_m} m for last December's forecast
                  ({ru.skill?.sites}, {ru.skill?.years}). Mostly shows what this monsoon already eroded; changes under ~30 m are within noise.
                </div>
              </div>
            );
          })()}

          {forecast?.horizons && (
            <div className="space-y-3">
              {(forecast.regime_shift || forecast.backtest?.status === 'available' || forecast.live_satellite_anchor_count != null) && (
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  {forecast.regime_shift?.regime && (
                    <span
                      className={`px-2.5 py-0.5 rounded-full font-extrabold uppercase ${
                        forecast.regime_shift.regime === 'accelerating_cut'
                          ? 'bg-red-600 text-white'
                          : forecast.regime_shift.regime === 'accreting'
                            ? 'bg-sky-600 text-white'
                            : 'bg-slate-200 text-slate-800'
                      }`}
                    >
                      Regime: {String(forecast.regime_shift.regime).replaceAll('_', ' ')} ({forecast.regime_shift.recent_3y_rate_m_per_year} m/yr)
                    </span>
                  )}
                  {(forecast as any).recent_activity_risk?.status === 'available' && (() => {
                    const ra = (forecast as any).recent_activity_risk;
                    const cls =
                      ra.level === 'very_active'
                        ? 'bg-red-50 text-red-800 border border-red-200'
                        : ra.level === 'active'
                          ? 'bg-amber-50 text-amber-800 border border-amber-200'
                          : 'bg-slate-100 text-slate-700 border border-slate-200';
                    return (
                      <span className={`px-2.5 py-0.5 rounded-full font-bold inline-flex items-center gap-1 ${cls}`}>
                        {ra.label}: max {ra.max_3yr_retreat_m} m/yr (3-yr)
                        <InfoTip text="Largest single-year retreat in the last 3 years (max3). Held-out AUC 0.64–0.79 for >50 m retreat next year; misses brand-new attack points on previously quiet banks." />
                      </span>
                    );
                  })()}
                  {(forecast as any).combined_risk?.status === 'available' && (() => {
                    const cr = (forecast as any).combined_risk;
                    const cls =
                      cr.level === 'very_high'
                        ? 'bg-red-600 text-white'
                        : cr.level === 'high'
                          ? 'bg-orange-100 text-orange-900 border border-orange-300'
                          : cr.level === 'moderate'
                            ? 'bg-amber-50 text-amber-800 border border-amber-200'
                            : 'bg-slate-100 text-slate-700 border border-slate-200';
                    return (
                      <span className={`px-2.5 py-0.5 rounded-full font-bold inline-flex items-center gap-1 ${cls}`}>
                        Bank risk: {cr.p_retreat_gt50m_pct}% chance of &gt;50 m retreat next year
                        <InfoTip text={`Combines the 2D U-Net, the largest recent retreat, the recent rate and the bank's usual yearly move. ${cr.skill?.weak ? `Teesta active-belt edges, held out by block: AUC ${cr.skill?.held_out_auc}, only slightly better than the base rate (${cr.skill?.base_rate_pct}%), so treat it as a rough guide.` : `Held-out reaches 2015–2026 (outer banks, braided banks and chars; v3 also weighs how still the bank has been lately): AUC ${cr.skill?.held_out_auc}, calibrated from 2% to 55% (base rate ${cr.skill?.base_rate_pct}%). The 20% riskiest banks retreated >50 m ${cr.skill?.top20_hit_rate_pct}% of the time.`}${cr.braided ? ' This transect has no single clear edge most years (braided), so it uses tracked edges and a wider band.' : ''}${cr.stopped ? ` The bank has stayed within ${cr.inputs?.recent_span_m} m for 4 years (protected or stable), which lowers the score.` : ''}`} />
                      </span>
                    );
                  })()}
                  <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold">
                    2025–2026 Live Anchors: {forecast.live_satellite_anchor_count ?? 0}
                  </span>
                  {forecast.backtest?.status === 'available' && (
                    <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 font-semibold">
                      Backtest MAE: {forecast.backtest.mae_m} m
                      {forecast.backtest.skill_vs_baseline_pct != null ? ` · Skill: ${forecast.backtest.skill_vs_baseline_pct}%` : ''}
                      {forecast.backtest.coverage_90_pct != null ? ` · 90% PI Cov: ${forecast.backtest.coverage_90_pct}%` : ''}
                    </span>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {forecast.horizons.map((h: any) => {
                  const label = h.label || h.horizon_label || h.horizon;
                  const shift = h.projected_shift_m ?? h.predicted_shift_m ?? 0;
                  const low = h.band_90_m?.[0] ?? h.lower_m;
                  const high = h.band_90_m?.[1] ?? h.upper_m;
                  const exp = h.exposure;
                  return (
                    <div key={label} className="p-3.5 rounded-xl bg-violet-50/70 border border-violet-200 space-y-1.5">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] font-bold uppercase text-violet-800">{label} projection</span>
                        {exp?.available && (
                          <span
                            className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase ${
                              exp.risk_tier === 'critical'
                                ? 'bg-red-600 text-white'
                                : exp.risk_tier === 'high'
                                  ? 'bg-amber-500 text-white'
                                  : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {exp.risk_tier}
                          </span>
                        )}
                      </div>
                      <div className="text-lg font-extrabold text-slate-900">
                        {Number(shift) >= 0 ? '+' : ''}
                        {Number(shift).toFixed(1)} m
                      </div>
                      {low != null && high != null && (
                        <div className="text-[11px] text-slate-600">
                          Likely range: {Number(low).toFixed(0)} m – {Number(high).toFixed(0)} m
                        </div>
                      )}
                      {/* band-based cut risk had little skill (docs/guides/bank-band-calibration.md): only shown where
                          the calibrated combined bank-risk score is not available */}
                      {h.prob_retreat_gt_25m_pct != null && (forecast as any).combined_risk?.status !== 'available' && (
                        <div className="text-[10px] text-violet-900 font-semibold">
                          Cut risk: &gt;25m {h.prob_retreat_gt_25m_pct}% · &gt;50m {h.prob_retreat_gt_50m_pct}% · &gt;100m {h.prob_retreat_gt_100m_pct}%
                        </div>
                      )}
                      {exp?.available && (
                        <div className="pt-1.5 border-t border-violet-200/70 text-[11px] text-slate-700 space-y-0.5">
                          <div>
                            <strong>{exp.buildings ?? 0}</strong> buildings · ~<strong>{exp.estimated_residents ?? 0}</strong> residents
                          </div>
                          <div className="text-slate-500">
                            {exp.schools ?? 0} school(s) · {exp.hospitals_clinics ?? 0} clinic(s) · {exp.road_km ?? 0} km road
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="bg-white border border-emerald-950/10 rounded-2xl p-5 shadow-sm space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-cyan-100 text-canal-600 grid place-items-center shrink-0">
                <GitBranch className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">
                  Canal Blockage Impact Simulator
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  <strong>Step 1:</strong> Click <em>Pick Spot on Map</em> and click any canal ·{' '}
                  <strong>Step 2:</strong> Click <em>Test Blockage</em> to see if blocking it cuts off drainage flow.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={onStartDrawOsmScenario}
                className="px-3.5 py-2 rounded-xl border border-canal-500 text-canal-700 bg-cyan-50 text-xs font-bold hover:bg-cyan-100"
              >
                Pick Spot on Map
              </button>
              <button
                type="button"
                disabled={!osmScenarioCoord || scenarioLoading}
                onClick={handleRunOsmScenario}
                className="px-4 py-2 rounded-xl bg-brand-600 text-white text-xs font-bold hover:bg-brand-700 disabled:opacity-45 shadow-sm"
              >
                {scenarioLoading ? 'Testing…' : 'Test Blockage'}
              </button>
              {osmScenarioCoord && (
                <button
                  type="button"
                  onClick={() => {
                    onClearOsmScenario();
                    setScenarioResult(null);
                  }}
                  className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          {scenarioError && (
            <div className="text-xs px-3 py-2 rounded-xl bg-red-50 border border-red-200 text-red-800">{scenarioError}</div>
          )}

          {scenarioResult && (
            <div className="p-3.5 rounded-xl bg-cyan-50/50 border border-cyan-200 text-xs space-y-1">
              <div className="font-bold text-slate-900">
                Canal tested: {scenarioResult.nearest_mapped_segment?.name || scenarioResult.nearest_mapped_segment?.waterway || 'Local khal segment'}
              </div>
              <div className="text-slate-700">
                {scenarioResult.connectivity_change?.network_split
                  ? `Blocking this spot splits drainage into ${scenarioResult.network_after?.connected_components ?? 'multiple'} disconnected parts!`
                  : `Drainage stays connected (${scenarioResult.network_after?.connected_components ?? 1} connected group(s)) via alternate channels.`}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 40-Year Water History Chart */}
      <div className="bg-white border border-emerald-950/10 rounded-2xl p-5 shadow-sm space-y-3">
        <div>
          <h3 className="text-sm font-extrabold text-slate-900">
            40-Year Water History (1984–2024) · {region?.label || ''}
          </h3>
          <p className="text-xs text-slate-500">
            Percentage of this area covered by open water each year (JRC Global Surface Water).
          </p>
        </div>

        {annualData.length > 0 ? (
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={annualData} margin={{ top: 8, right: 16, left: -12, bottom: 4 }}>
                <defs>
                  <linearGradient id="waterFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0e7490" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#0e7490" stopOpacity={0.04} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="year" tick={{ fontSize: 11 }} />
                <YAxis unit="%" domain={[0, 100]} tick={{ fontSize: 11 }} />
                <Tooltip formatter={(val: any) => [`${val}%`, 'Water coverage']} />
                <Area type="monotone" dataKey="waterPct" stroke="#0e7490" strokeWidth={2.2} fill="url(#waterFill)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <div className="h-32 rounded-xl bg-slate-50 border border-dashed border-slate-200 grid place-items-center text-xs text-slate-500">
            40-year satellite history is unavailable for this newly scanned location.
          </div>
        )}
      </div>

      {/* CHIRPS v3 Rainfall Card */}
      <ChirpsRainfallCard region={region} />
    </div>
  );
}
