import { useEffect, useRef, useState } from 'react';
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
import { localise } from '../../i18n/localise';
import type { BankShiftForecastResponse, ModuleId, RegionItem, WaterHistoryResponse } from '../../types/canalwatch';
import { roundPeople } from '../map/peopleRange.ts';
import { ListenButton } from '../common/ListenButton';
import { lengthLike } from '../../utils/everyday';
import { useSimple } from '../../utils/viewMode';
import { InfoTip } from '../common/InfoTip';
import { ChirpsRainfallCard } from './ChirpsRainfallCard';
import { ForecastSuiteCards } from './ForecastSuiteCards';

import { ChartTable } from '../common/ChartTable';

interface HydrologyPanelProps {
  lang?: 'en' | 'bn';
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
  lang = 'en',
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
  const tt = (en: string, b: string) => (lang === 'bn' ? b : en);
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
    setForecastLoading(false);
    setForecastError(null);
    setScenarioResult(null);
    setScenarioLoading(false);
    setScenarioError(null);
    // a slow reply for the previous place must not show under the new place's name
    let cancelled = false;
    const keep = <T,>(set: (v: T) => void) => (v: T) => { if (!cancelled) set(v); };
    api.getWaterHistory(region.id).then(keep(setWaterHistory)).catch(() => {});
    api.getWeather(region.id)
      .then((data) => {
        if (cancelled) return;
        setWeather(data);
        setWeatherError(false);
      })
      .catch(() => {
        if (cancelled) return;
        setWeather(null);
        setWeatherError(true);
      });
    api.getTerrain(region.id).then(keep(setTerrain)).catch(() => {});
    api.getSoil(region.id).then(keep(setSoil)).catch(() => {});
    api.getOsmWaterwaysSummary(region.id).then(keep(setOsmSummary)).catch(() => {});
    return () => { cancelled = true; };
  }, [region?.id]);

  // the place shown now: an answer for an earlier place, or after this section was closed, is dropped
  const regionIdRef = useRef<string | undefined>(region?.id);
  regionIdRef.current = region?.id;
  useEffect(() => () => { regionIdRef.current = undefined; }, []);

  const handleRunForecast = async () => {
    if (!region || transectCoords.length !== 2) return;
    const shown = () => regionIdRef.current === region.id;
    setForecastLoading(true);
    setForecastError(null);
    try {
      const res = await api.runBankShiftForecast(
        region.id,
        [transectCoords[0], transectCoords[1]],
        `${region.label_en || region.label} transect`
      );
      if (!shown()) return;
      setForecast(res);
      if (!res.horizons) {
        setForecastError(tt('No clear riverbank was found along this line. Draw it across one bank, starting in the water and ending on land.',
          'এই রেখায় স্পষ্ট নদীতীর পাওয়া যায়নি। একটি তীরের আড়াআড়ি আঁকুন: শুরু পানিতে, শেষ মাটিতে।'));
      }
      // no-change rivers have no distance estimate worth pinning on the map (0 m would read as 'no erosion')
      if (res.horizons) onForecastReady((res as any).forecast_method === 'no_change' ? [] : res.horizons);
    } catch (err: any) {
      if (!shown()) return;
      const code = String(err?.code || ''); // the server's own English, before translation
      const msg = String(err?.message || '');
      setForecastError(
        /no longer than 5000/.test(code)
          ? tt('The line is too long: keep it under 5 km. Draw it across one riverbank, from water to land.', 'রেখাটি অনেক লম্বা: ৫ কিমির কম রাখুন। একটি তীরের আড়াআড়ি, পানি থেকে মাটির দিকে আঁকুন।')
          : /at least 60 m/.test(code)
            ? tt('The line is too short: make it at least 60 m, from the water across the bank onto land.', 'রেখাটি খুব ছোট: পানি থেকে তীর পেরিয়ে মাটি পর্যন্ত অন্তত ৬০ মিটার করুন।')
            : msg || tt('Riverbank erosion forecast failed.', 'তীর ভাঙনের অনুমান করা যায়নি।')
      );
    } finally {
      if (shown()) setForecastLoading(false);
    }
  };

  const handleRunOsmScenario = async () => {
    if (!region || !osmScenarioCoord) return;
    const shown = () => regionIdRef.current === region.id;
    setScenarioLoading(true);
    setScenarioError(null);
    try {
      const res = await api.runOsmConnectivityScenario(region.id, osmScenarioCoord[0], osmScenarioCoord[1]);
      if (!shown()) return;
      setScenarioResult(res);
      onOsmScenarioResult(res);
    } catch (err: any) {
      if (shown()) setScenarioError(err.message || 'Blockage test failed.');
    } finally {
      if (shown()) setScenarioLoading(false);
    }
  };

  const simple = useSimple();
  const rainText = weather
    ? tt(`Weather now: ${weather.current?.temperature_2m ?? 'unknown'} degrees. Rain in the next 24 hours: ${weather.next_24h_precipitation_mm ?? 'unknown'} millimetres.`,
      `এখন তাপমাত্রা ${weather.current?.temperature_2m ?? 'অজানা'} ডিগ্রি। আগামী ২৪ ঘণ্টায় বৃষ্টি ${weather.next_24h_precipitation_mm ?? 'অজানা'} মিলিমিটার।`)
    : '';
  const PRIORITY: Record<string, [string, string]> = { very_high: ['very high', 'খুব উচ্চ'], high: ['high', 'উচ্চ'], moderate: ['medium', 'মাঝারি'], low: ['low', 'কম'] };
  const bankText = forecast?.horizons
    ? [
        (forecast as any).combined_risk?.status === 'available'
          ? tt(`Priority for a visit: ${(PRIORITY[(forecast as any).combined_risk.level] || [(forecast as any).combined_risk.level])[0]}.`,
            `পরিদর্শনের অগ্রাধিকার: ${(PRIORITY[(forecast as any).combined_risk.level] || ['', 'জানা নেই'])[1]}।`)
          : '',
        (forecast as any).forecast_method === 'no_change'
          ? tt('The distance cannot be predicted on this river. That does not mean the bank is safe.', 'এই নদীতে দূরত্ব অনুমান করা যায় না। এর মানে তীর নিরাপদ নয়।')
          : forecast.horizons.map((h: any) => {
              const m = Number(h.projected_shift_m ?? h.predicted_shift_m ?? 0);
              const label = String(h.label || h.horizon_label || h.horizon);
              const bnLabel = label.replace(/(\d+)\s*days?/i, '$1 দিন').replace(/(\d+)\s*years?/i, '$1 বছর').replace(/(\d+)\s*months?/i, '$1 মাস');
              return tt(`${label}: the bank may move about ${Math.abs(m).toFixed(0)} metres, ${lengthLike(m)}.`, `${bnLabel}: তীর প্রায় ${Math.abs(m).toFixed(0)} মিটার সরতে পারে, ${lengthLike(m, 'bn')}।`);
            }).join(' '),
        tt('Check on the ground.', 'মাঠে যাচাই করুন।'),
      ].filter(Boolean).join(' ')
    : '';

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
            {tt("Today's weather", 'আজকের আবহাওয়া')}
          </div>
          <div className="text-xl font-extrabold text-slate-900">
            {weather?.current?.temperature_2m != null
              ? `${weather.current.temperature_2m}°C`
              : weatherError
                ? tt('Unavailable', 'পাওয়া যায়নি')
                : '—'}
          </div>
          <div className="text-xs text-slate-500">
            {weatherError
              ? tt('Live weather temporarily offline.', 'আবহাওয়ার তথ্য এখন পাওয়া যাচ্ছে না।')
              : tt(`Next 24h rain: ${weather?.next_24h_precipitation_mm ?? '—'} mm (${weather?.next_24h_max_precipitation_probability_percent ?? '—'}% chance)`, `আগামী ২৪ ঘণ্টায় বৃষ্টি: ${weather?.next_24h_precipitation_mm ?? '—'} মিমি (সম্ভাবনা ${weather?.next_24h_max_precipitation_probability_percent ?? '—'}%)`)}
          </div>
          {rainText && <ListenButton lang={lang === 'bn' ? 'bn' : 'en'} about={tt('weather', 'আবহাওয়া')} text={rainText} />}
        </div>

        {!simple && <><div className="bg-white border border-emerald-950/10 rounded-2xl p-4 shadow-sm space-y-1">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-700">
            <Activity className="w-4 h-4 text-canal-600" />
            {tt('Mapped rivers & canals', 'ম্যাপ করা নদী ও খাল')}
          </div>
          <div className="text-xl font-extrabold text-slate-900">
            {osmSummary?.mapped_length_km != null ? `${Number(osmSummary.mapped_length_km).toFixed(1)} km` : '—'}
          </div>
          <div className="text-xs text-slate-500">
            {tt(`${osmSummary?.feature_count ?? '—'} mapped channels · ${osmSummary?.topology?.connected_components ?? '—'} network(s)`, `${osmSummary?.feature_count ?? '—'}টি জলপথ · ${osmSummary?.topology?.connected_components ?? '—'}টি নেটওয়ার্ক`)}
          </div>
        </div>

        <div className="bg-white border border-emerald-950/10 rounded-2xl p-4 shadow-sm space-y-1">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-700">
            <Mountain className="w-4 h-4 text-emerald-700" />
            {tt('Ground height', 'মাটির উচ্চতা')}
            <InfoTip text={tt('Height of the ground above sea level (Copernicus, 30 m detail).', 'সমুদ্রপৃষ্ঠ থেকে মাটির উচ্চতা (কোপার্নিকাস, ৩০ মিটার)।')} />
          </div>
          <div className="text-xl font-extrabold text-slate-900">
            {terrain?.elevation?.median_m != null ? `${Number(terrain.elevation.median_m).toFixed(1)} m` : '—'}
          </div>
          <div className="text-xs text-slate-500">
            {tt('Height variation', 'উচ্চতার পার্থক্য')}:{' '}
            {terrain?.elevation?.p90_minus_p10_relief_m != null
              ? `${Number(terrain.elevation.p90_minus_p10_relief_m).toFixed(1)} m`
              : '—'}
          </div>
        </div>

        <div className="bg-white border border-emerald-950/10 rounded-2xl p-4 shadow-sm space-y-1">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-700">
            <Compass className="w-4 h-4 text-amber-700" />
            {tt('Clay in the topsoil', 'উপরের মাটিতে কাদা')}
            <InfoTip text={tt('How much clay is in the top soil. Less clay means looser soil that washes away faster. (ISRIC SoilGrids, 250 m.)', 'উপরের মাটিতে কতটা কাদা। কাদা কম হলে মাটি আলগা, দ্রুত ভেঙে যায়। (ISRIC SoilGrids, ২৫০ মিটার)')} />
          </div>
          <div className="text-xl font-extrabold text-slate-900">
            {soil?.layers?.clay?.spatial_median != null
              ? `${Number(soil.layers.clay.spatial_median).toFixed(0)} ${soil.layers.clay.units || '%'}`
              : '—'}
          </div>
          <div className="text-xs text-slate-500">
            {tt('Organic carbon', 'জৈব কার্বন')}: {soil?.layers?.soc?.spatial_median != null ? `${Number(soil.layers.soc.spatial_median).toFixed(1)} g/kg` : '—'}
          </div>
        </div></>}
      </div>

      {/* Flood information (FFWC links) + canal filling & choking and 2D erosion cards */}
      <ForecastSuiteCards region={region} activeModule={activeModule} lang={lang} />

      {/* Primary Interactive Tool: Erosion Forecaster OR Canal Blockage Simulator */}
      {activeModule === 'charlife' && region?.has_bank_history === false ? (
        <div className="bg-white border border-emerald-950/10 rounded-2xl p-5 shadow-sm text-sm text-slate-600">
          {tt('Riverbank prediction is not available here: it needs about 40 years of riverbank lines, which are only prepared for the built-in river places.',
            'এখানে নদীতীরের পূর্বাভাস নেই: এর জন্য প্রায় ৪০ বছরের তীররেখা লাগে, যা শুধু আগে থেকে রাখা নদীর জায়গাগুলোর জন্য তৈরি আছে।')}
        </div>
      ) : activeModule === 'charlife' ? (
        <div className="bg-white border border-emerald-950/10 rounded-2xl p-5 shadow-sm space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-orange-100 text-char-600 grid place-items-center shrink-0">
                <TrendingUp className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-ink inline-flex items-center gap-1.5">
                  {tt('How far the riverbank may move (3 months to 3 years)', 'নদীর তীর কতদূর সরতে পারে (৩ মাস থেকে ৩ বছর)')}
                  <InfoTip text={tt('Uses 40 years of riverbank lines from satellites, recent rain, how sticky the soil is and how fast the river level drops.', '৪০ বছরের স্যাটেলাইট তীররেখা, সাম্প্রতিক বৃষ্টি, মাটির ধরন ও নদীর পানি কত দ্রুত নামে তা দেখে।')} />
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {tt('Step 1: press “Draw line on map”, then click two points across a riverbank, from water to land (keyboard: move the map with the arrow keys and press Enter at each point). Step 2: press “Predict erosion”.',
                    'ধাপ ১: “মানচিত্রে রেখা আঁকুন” চাপুন, তারপর তীরের আড়াআড়ি পানি থেকে মাটির দিকে দুটি বিন্দুতে ক্লিক করুন (কিবোর্ড: তীর চিহ্নে মানচিত্র সরিয়ে প্রতিটি বিন্দুতে Enter চাপুন)। ধাপ ২: “ভাঙন অনুমান করুন” চাপুন।')}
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
                {tt('Draw line on map', 'মানচিত্রে রেখা আঁকুন')}
              </button>
              <button
                type="button"
                disabled={transectCoords.length !== 2 || forecastLoading}
                onClick={handleRunForecast}
                className="px-4 py-2 rounded-xl bg-brand-600 text-white text-xs font-bold hover:bg-brand-700 disabled:opacity-45 shadow-sm"
              >
                {forecastLoading ? tt('Predicting…', 'হিসাব হচ্ছে…') : tt('Predict erosion', 'ভাঙন অনুমান করুন')}
              </button>
              {transectCoords.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    onClearTransect();
                    setForecast(null);
                    setForecastError(null);
                  }}
                  className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  {tt('Clear', 'মুছুন')}
                </button>
              )}
            </div>
          </div>

          {transectCoords.length > 0 && (
            <div className="text-xs text-slate-600 bg-slate-50 px-3 py-2 rounded-xl font-mono border border-slate-200/70">
              {tt('Line points', 'রেখার বিন্দু')}: {transectCoords.map((c) => `${c[1].toFixed(4)}°N, ${c[0].toFixed(4)}°E`).join('  →  ')}
            </div>
          )}

          {forecastError && (
            <div className="text-xs px-3 py-2 rounded-xl bg-red-50 border border-red-200 text-red-800">{forecastError}</div>
          )}

          {!simple && (forecast as any)?.monsoon_covariate?.applied_to_forecast === false && (
            <div className="text-xs text-slate-600">
              {tt('Context only: these rain, soil and river-drop factors are shown for reference. They are not applied to the forecast, because their weights were never fitted or backtested. The Jamuna distance forecast uses the last observed bank position. Inspect high-priority areas even when the central estimate shows no movement.',
                'শুধু প্রসঙ্গের জন্য: বৃষ্টি, মাটি ও পানি নামার এই তথ্য পূর্বাভাসে যোগ করা হয় না, কারণ এগুলোর প্রভাব পরীক্ষা করা হয়নি। যমুনার দূরত্বের পূর্বাভাস শেষ দেখা তীরের অবস্থান ধরে। মাঝের অনুমানে নড়াচড়া না দেখালেও উচ্চ অগ্রাধিকারের জায়গা পরিদর্শন করুন।')}
            </div>
          )}
          {!simple && (forecast as any)?.monsoon_covariate && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
              <div className="p-3 rounded-xl bg-sky-50/70 border border-sky-200/80">
                <div className="text-2xs font-bold text-sky-800 inline-flex items-center gap-1">
                  {tt('Rain and soil wetness', 'বৃষ্টি ও মাটির আর্দ্রতা')}
                  <InfoTip text={tt('Rain forecast for the next 7 days and how wet the soil already is. Rain data older than 14 days is shown only as history.', 'আগামী ৭ দিনের বৃষ্টির পূর্বাভাস ও মাটি কতটা ভেজা। ১৪ দিনের বেশি পুরোনো বৃষ্টির তথ্য শুধু ইতিহাস হিসেবে দেখানো হয়।')} />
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
                <div className="text-2xs text-slate-500">
                  {(forecast as any).monsoon_covariate.chirps_is_stale && (forecast as any).monsoon_covariate.chirps_latest_date_utc
                    ? `API ${(forecast as any).monsoon_covariate.soil_saturation_api_mm ?? '—'} mm · CHIRPS: ${(forecast as any).monsoon_covariate.chirps_latest_date_utc} (historical)`
                    : (forecast as any).monsoon_covariate.chirps_total_mm != null
                      ? `${(forecast as any).monsoon_covariate.chirps_total_mm} mm (${(forecast as any).monsoon_covariate.chirps_days_used}d)`
                      : (forecast as any).monsoon_covariate.rainfall_source || 'Rainfall driver'}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200/80">
                <div className="text-2xs font-bold text-amber-800 inline-flex items-center gap-1">
                  {tt('Bank soil weakness', 'তীরের মাটির দুর্বলতা')}
                  <InfoTip text={tt('How sandy or clayey the soil is. A rough guide only (ISRIC SoilGrids, 250 m).', 'মাটি কতটা বালুময় বা কাদাময়। শুধু মোটামুটি ধারণা (ISRIC SoilGrids, ২৫০ মিটার)।')} />
                </div>
                <div className="font-extrabold text-slate-900 mt-0.5">
                  {(forecast as any).monsoon_covariate.soil_erodibility_factor != null
                    ? `${(forecast as any).monsoon_covariate.soil_erodibility_factor}×`
                    : '—'}
                </div>
                <div className="text-2xs text-slate-500">
                  {(forecast as any).monsoon_covariate.soil_sand_median != null
                    ? `Sand ${(forecast as any).monsoon_covariate.soil_sand_median}% / Clay ${(forecast as any).monsoon_covariate.soil_clay_median}% (ratio ${(forecast as any).monsoon_covariate.soil_sand_clay_ratio}, uncalibrated)`
                    : (forecast as any).monsoon_covariate.soil_sand_clay_ratio != null
                      ? `Non-Clay Texture Proxy (Uncalibrated) · ${(forecast as any).monsoon_covariate.soil_sand_clay_ratio}`
                      : '250 m bank texture'}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200/80">
                <div className="text-2xs font-bold text-emerald-800 inline-flex items-center gap-1">
                  {(forecast as any).monsoon_covariate.applied_to_forecast === false ? tt('Combined factor (not applied)', 'মিলিত গুণক (প্রয়োগ হয়নি)') : tt('Combined erosion factor', 'মিলিত ভাঙন গুণক')}
                  <InfoTip text={(forecast as any).monsoon_covariate.applied_to_forecast === false
                    ? 'Heuristic multi-driver factor, shown for context only. It does not change the forecast.'
                    : 'Multi-driver scaling factor applied to the 90-day riverbank displacement forecast.'} />
                </div>
                <div className="font-extrabold text-slate-900 mt-0.5">
                  {(forecast as any).monsoon_covariate.combined_90d_multiplier != null ? `${(forecast as any).monsoon_covariate.combined_90d_multiplier}×` : '—'}
                </div>
                <div className="text-2xs text-slate-500">
                  {String((forecast as any).monsoon_covariate.season_phase || '').replaceAll('_', ' ')}
                </div>
              </div>
            </div>
          )}

          {(() => {
            const ru = (forecast as any)?.radar_november_update;
            if ((simple && ru?.status !== 'available') || !ru || !ru.status) return null;
            if (ru.status !== 'available') {
              return ru.notice ? (
                <div className="text-xs text-slate-500 p-2 rounded-lg bg-slate-50 border border-slate-200">
                  {tt('November radar bankline', 'নভেম্বরের রাডার তীররেখা')}: <span lang={lang === 'bn' ? 'en' : undefined}>{ru.notice}</span>
                </div>
              ) : null;
            }
            const cut = ru.direction === 'retreat_toward_land';
            return (
              <div className={`p-3 rounded-xl border text-xs space-y-1 ${cut ? 'bg-amber-50 border-amber-200' : 'bg-slate-50 border-slate-200'}`}>
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="text-2xs font-bold text-slate-600">{tt('Bank after this monsoon (radar images)', 'এই বর্ষার পর তীর (রাডার ছবি)')}</span>
                  <span className={`px-2 py-0.5 rounded-full text-2xs font-bold ${cut ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}`}>
                    {cut ? tt(`${Math.abs(ru.change_since_last_optical_m)} m cut since last optical bank`, `আগের ছবির পর ${Math.abs(ru.change_since_last_optical_m)} মিটার ভেঙেছে`)
                      : ru.direction === 'accretion_toward_water' ? tt(`${Math.abs(ru.change_since_last_optical_m)} m built out`, `${Math.abs(ru.change_since_last_optical_m)} মিটার জমি জেগেছে`) : tt('No clear change', 'স্পষ্ট পরিবর্তন নেই')}
                  </span>
                </div>
                {!simple && <><div className="text-xs text-slate-700">
                  {tt(`Bank at ${ru.position_m} m along the transect (${ru.window}, ${ru.scenes} radar scenes); last optical bank ${forecast?.last_observed_position_m} m (${forecast?.last_observed_period}).`,
                    `আপনার রেখার ${ru.position_m} মিটারে এখন তীর (${ru.window}, ${ru.scenes}টি রাডার ছবি); আগের সাধারণ ছবিতে ছিল ${forecast?.last_observed_position_m} মিটারে (${forecast?.last_observed_period})।`)}
                </div>
                <div className="text-2xs text-slate-500">
                  {tt(`Backtest: ${ru.skill?.mae_radar_m} m mean error vs ${ru.skill?.mae_half_trend_m} m for last December's forecast (${ru.skill?.sites}, ${ru.skill?.years}). Mostly shows what this monsoon already eroded; changes under ~30 m are within noise.`,
                    `আগের বছরে মিলিয়ে গড় ভুল ${ru.skill?.mae_radar_m} মিটার; গত ডিসেম্বরের পূর্বাভাসে ${ru.skill?.mae_half_trend_m} মিটার (${ru.skill?.sites}, ${ru.skill?.years})। এই বর্ষায় যা ভেঙে গেছে মূলত তা-ই দেখায়; প্রায় ৩০ মিটারের কম পরিবর্তন ধরা যায় না।`)}
                </div></>}
              </div>
            );
          })()}

          {forecast?.horizons && (
            <div className="space-y-3">
              <ListenButton lang={lang === 'bn' ? 'bn' : 'en'} about={tt('riverbank prediction', 'নদীতীরের অনুমান')} text={bankText} />
              {(forecast.regime_shift || forecast.backtest?.status === 'available' || forecast.live_satellite_anchor_count != null) && (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {forecast.regime_shift?.regime && (
                    <span
                      className={`px-2.5 py-0.5 rounded-full font-extrabold ${
                        forecast.regime_shift.regime === 'accelerating_cut'
                          ? 'bg-red-600 text-white'
                          : forecast.regime_shift.regime === 'accreting'
                            ? 'bg-sky-600 text-white'
                            : 'bg-slate-200 text-slate-800'
                      }`}
                    >
                      {lang === 'bn'
                        ? `ধরন: ${({ accelerating_cut: 'দ্রুত ভাঙছে', accreting: 'চর জাগছে', steady: 'স্থির', stable: 'স্থির', decelerating: 'ভাঙন কমছে' } as Record<string, string>)[String(forecast.regime_shift.regime)] || String(forecast.regime_shift.regime).replaceAll('_', ' ')} (বছরে ${forecast.regime_shift.recent_3y_rate_m_per_year} মিটার)`
                        : `Regime: ${String(forecast.regime_shift.regime).replaceAll('_', ' ')} (${forecast.regime_shift.recent_3y_rate_m_per_year} m/yr)`}
                    </span>
                  )}
                  {!simple && (forecast as any).recent_activity_risk?.status === 'available' && (() => {
                    const ra = (forecast as any).recent_activity_risk;
                    const cls =
                      ra.level === 'very_active'
                        ? 'bg-red-50 text-red-800 border border-red-200'
                        : ra.level === 'active'
                          ? 'bg-amber-50 text-amber-800 border border-amber-200'
                          : 'bg-slate-100 text-slate-700 border border-slate-200';
                    return (
                      <span className={`px-2.5 py-0.5 rounded-full font-bold inline-flex items-center gap-1 ${cls}`}>
                        {lang === 'bn'
                          ? `${({ very_active: 'খুব সক্রিয়', active: 'সক্রিয়' } as Record<string, string>)[ra.level] || 'গত ৩ বছর শান্ত'}: সর্বোচ্চ বছরে ${ra.max_3yr_retreat_m} মিটার (৩ বছরে)`
                          : `${ra.label}: max ${ra.max_3yr_retreat_m} m/yr (3-yr)`}
                        <InfoTip text={tt('The biggest one-year bank loss in the last 3 years. It warns well where banks are already eroding, but misses banks that start eroding for the first time.', 'গত ৩ বছরে এক বছরে সবচেয়ে বেশি তীর ভাঙন। যেখানে আগে থেকেই ভাঙছে সেখানে ভালো সতর্ক করে, কিন্তু প্রথমবার ভাঙা শুরু হলে ধরতে পারে না।')} />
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
                        {tt('Inspection priority', 'পরিদর্শনের অগ্রাধিকার')}: {lang === 'bn' ? ({ very_high: 'খুব উচ্চ', high: 'উচ্চ', moderate: 'মাঝারি', low: 'কম' } as Record<string, string>)[cr.level] || cr.level : cr.level?.replace('_', ' ')}
                        <InfoTip text={simple ? tt('Made from how much this bank has moved in past years and from satellite pictures. Go to the highest ones first.', 'আগের বছরগুলোতে তীর কতটা সরেছে আর স্যাটেলাইট ছবি মিলিয়ে তৈরি। সবচেয়ে উচ্চগুলো আগে দেখুন।') : tt(`Combines the 2D U-Net, the largest recent retreat, the recent rate and the bank's usual yearly move. ${cr.skill?.weak ? `Teesta active-belt edges, held out by block: AUC ${cr.skill?.held_out_auc}, only slightly better than the base rate (${cr.skill?.base_rate_pct}%), so treat it as a rough guide.` : `Held-out reaches 2015–2026 (outer banks, braided banks and chars; v3 also weighs how still the bank has been lately): AUC ${cr.skill?.held_out_auc}, calibrated from 2% to 55% (base rate ${cr.skill?.base_rate_pct}%). The 20% riskiest banks retreated >50 m ${cr.skill?.top20_hit_rate_pct}% of the time.`}${cr.braided ? ' This transect has no single clear edge most years (braided), so it uses tracked edges and a wider band.' : ''}${cr.stopped ? ` The bank has stayed within ${cr.inputs?.recent_span_m} m for 4 years (protected or stable), which lowers the score.` : ''}`,
                          `ইউ-নেট মডেল, সাম্প্রতিক সবচেয়ে বড় ভাঙন, সাম্প্রতিক হার ও তীর সাধারণত বছরে কতটা সরে, তা মিলিয়ে হিসাব। ${cr.skill?.weak ? `তিস্তায় স্কোর দুর্বল (এইউসি ${cr.skill?.held_out_auc}, সাধারণ হার ${cr.skill?.base_rate_pct}%), তাই মোটামুটি ধারণা হিসেবে নিন।` : `২০১৫–২০২৬ সালের আলাদা রাখা নদী-অংশে যাচাই: এইউসি ${cr.skill?.held_out_auc} (সাধারণ হার ${cr.skill?.base_rate_pct}%)। সবচেয়ে ঝুঁকির ২০% তীর ${cr.skill?.top20_hit_rate_pct}% ক্ষেত্রে ৫০ মিটারের বেশি ভেঙেছে।`}${cr.braided ? ' এখানে নদী কয়েকটি ধারায় ভাগ হওয়ায় একটি স্পষ্ট তীর নেই, তাই সীমা চওড়া।' : ''}${cr.stopped ? ` তীরটি ৪ বছর ধরে ${cr.inputs?.recent_span_m} মিটারের মধ্যে আছে (সুরক্ষিত বা স্থির), তাই স্কোর কমানো হয়েছে।` : ''}`)} />
                      </span>
                    );
                  })()}
                  {!simple && <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold">
                    {tt('Recent satellite bank lines (2025–2026)', 'সাম্প্রতিক স্যাটেলাইট তীররেখা (২০২৫–২০২৬)')}: {forecast.live_satellite_anchor_count ?? 0}
                  </span>}
                  {!simple && forecast.backtest?.status === 'available' && (
                    <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 font-semibold">
                      {tt('Average error on past years', 'আগের বছরে গড় ভুল')}: {forecast.backtest.mae_m} m
                      {forecast.backtest.skill_vs_baseline_pct != null ? tt(` · ${forecast.backtest.skill_vs_baseline_pct}% better than a simple guess`, ` · সাধারণ অনুমানের চেয়ে ${forecast.backtest.skill_vs_baseline_pct}% ভালো`) : ''}
                      {forecast.backtest.coverage_90_pct != null ? tt(` · range held the true value ${forecast.backtest.coverage_90_pct}% of the time`, ` · সীমার মধ্যে আসল মান ছিল ${forecast.backtest.coverage_90_pct}% সময়`) : ''}
                    </span>
                  )}
                </div>
              )}

              {(forecast as any).forecast_method === 'no_change' && (
                <div className="text-xs p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-950">
                  {tt('On this river, past bank lines were best predicted by "no change", so no distance is forecast. That does not mean the bank is safe: use the inspection priority above and the range below, and check on the ground.',
                    'এই নদীতে আগের তীররেখা "কোনো পরিবর্তন নেই" ধরে সবচেয়ে ভালো মিলেছে, তাই দূরত্বের পূর্বাভাস দেওয়া হয়নি। এর মানে তীর নিরাপদ নয়: উপরের পরিদর্শনের অগ্রাধিকার ও নিচের সীমা দেখুন, মাঠে যাচাই করুন।')}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {forecast.horizons.map((h: any) => {
                  const rawLabel = String(h.label || h.horizon_label || h.horizon);
                  const label = lang === 'bn'
                    ? rawLabel.replace(/(\d+)\s*days?/i, '$1 দিন').replace(/(\d+)\s*years?/i, '$1 বছর').replace(/(\d+)\s*months?/i, '$1 মাস')
                    : rawLabel;
                  const shift = h.projected_shift_m ?? h.predicted_shift_m ?? 0;
                  const low = h.band_90_m?.[0] ?? h.lower_m;
                  const high = h.band_90_m?.[1] ?? h.upper_m;
                  const exp = h.exposure;
                  return (
                    <div key={label} className="p-3.5 rounded-xl bg-violet-50/70 border border-violet-200 space-y-1.5">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-bold text-violet-800">{tt(`${label} projection`, `${label} পরের অনুমান`)}</span>
                        {exp?.available && (
                          <span
                            className={`px-1.5 py-0.5 rounded text-2xs font-extrabold ${
                              exp.risk_tier === 'critical'
                                ? 'bg-red-600 text-white'
                                : exp.risk_tier === 'high'
                                  ? 'bg-amber-500 text-white'
                                  : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {lang === 'bn' ? ({ critical: 'খুব উচ্চ', high: 'উচ্চ', moderate: 'মাঝারি', low: 'কম' } as Record<string, string>)[exp.risk_tier] || exp.risk_tier : exp.risk_tier}
                          </span>
                        )}
                      </div>
                      {(forecast as any).forecast_method === 'no_change' ? (
                        <div className="text-base font-extrabold text-slate-900">{tt('Distance uncertain', 'দূরত্ব অনিশ্চিত')}</div>
                      ) : (
                        <div className="text-lg font-extrabold text-slate-900">
                          {Number(shift) >= 0 ? '+' : ''}
                          {Number(shift).toFixed(simple ? 0 : 1)} m
                          <span className="block text-sm font-semibold text-slate-700">{lengthLike(shift, lang === 'bn' ? 'bn' : 'en')}</span>
                        </div>
                      )}
                      {low != null && high != null && (
                        <div className="text-xs text-slate-600">
                          {tt('Bank likely between', 'তীর সম্ভবত থাকবে')} {Number(low).toFixed(0)}–{Number(high).toFixed(0)} m{' '}
                          {tt('along your line (from its water-side start)', 'আপনার রেখার উপর (পানির দিকের শুরু থেকে)')}
                        </div>
                      )}
                      {/* band-based cut risk had little skill (docs/guides/bank-band-calibration.md): only shown where
                          the calibrated combined bank-risk score is not available */}
                      {h.prob_retreat_gt_25m_pct != null && (forecast as any).combined_risk?.status !== 'available' && (
                        <div className="text-2xs text-violet-900 font-semibold">
                          {tt('Cut risk', 'ভাঙনের ঝুঁকি')}: &gt;25 m {h.prob_retreat_gt_25m_pct}% · &gt;50 m {h.prob_retreat_gt_50m_pct}% · &gt;100 m {h.prob_retreat_gt_100m_pct}%
                        </div>
                      )}
                      {exp?.available && (
                        <div className="pt-1.5 border-t border-violet-200/70 text-xs text-slate-700 space-y-0.5">
                          <div>
                            {tt('about', 'প্রায়')} <strong>{roundPeople(exp.estimated_residents ?? 0).toLocaleString('en-US')}</strong> {tt('people', 'জন মানুষ')} · {exp.buildings ?? 0} {tt('mapped buildings', 'মানচিত্রে আঁকা ভবন')}
                          </div>
                          <div className="text-slate-500">
                            {exp.schools ?? 0} {tt('school(s)', 'স্কুল')} · {exp.hospitals_clinics ?? 0} {tt('clinic(s)', 'ক্লিনিক')} · {exp.road_km ?? 0} {tt('km road', 'কিমি রাস্তা')}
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
                <h3 className="text-base font-bold text-ink">
                  {tt('What happens if this canal is blocked?', 'খাল আটকে গেলে কী হবে?')}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {tt('Step 1: press “Pick spot on map”, then click any canal (keyboard: move the map with the arrow keys and press Enter). Step 2: press “Test blockage” to see if blocking it cuts off drainage.',
                    'ধাপ ১: “মানচিত্রে জায়গা বাছুন” চাপুন, তারপর যেকোনো খালে ক্লিক করুন (কিবোর্ড: তীর চিহ্নে মানচিত্র সরিয়ে Enter চাপুন)। ধাপ ২: “আটকানো পরীক্ষা করুন” চাপুন, দেখুন পানি নিষ্কাশন বন্ধ হয় কি না।')}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={onStartDrawOsmScenario}
                className="px-3.5 py-2 rounded-xl border border-canal-500 text-canal-700 bg-cyan-50 text-xs font-bold hover:bg-cyan-100"
              >
                {tt('Pick spot on map', 'মানচিত্রে জায়গা বাছুন')}
              </button>
              <button
                type="button"
                disabled={!osmScenarioCoord || scenarioLoading}
                onClick={handleRunOsmScenario}
                className="px-4 py-2 rounded-xl bg-brand-600 text-white text-xs font-bold hover:bg-brand-700 disabled:opacity-45 shadow-sm"
              >
                {scenarioLoading ? tt('Testing…', 'পরীক্ষা হচ্ছে…') : tt('Test blockage', 'আটকানো পরীক্ষা করুন')}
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
                  {tt('Clear', 'মুছুন')}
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
                {tt('Canal tested', 'পরীক্ষিত খাল')}: {scenarioResult.nearest_mapped_segment?.name || scenarioResult.nearest_mapped_segment?.waterway || tt('Local khal segment', 'স্থানীয় খালের অংশ')}
              </div>
              <div className="text-slate-700">
                {scenarioResult.connectivity_change?.network_split
                  ? tt(`Blocking this spot splits drainage into ${scenarioResult.network_after?.connected_components ?? 'multiple'} disconnected parts!`, `এই জায়গা আটকালে নিষ্কাশন ${scenarioResult.network_after?.connected_components ?? 'কয়েকটি'} বিচ্ছিন্ন ভাগে ভাগ হয়ে যায়!`)
                  : tt(`Drainage stays connected (${scenarioResult.network_after?.connected_components ?? 1} connected group(s)) via alternate channels.`, `অন্য খাল দিয়ে নিষ্কাশন যুক্ত থাকে (${scenarioResult.network_after?.connected_components ?? 1}টি যুক্ত দল)।`)}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 40-Year Water History Chart */}
      <div className="bg-white border border-emerald-950/10 rounded-2xl p-5 shadow-sm space-y-3">
        <div>
          <h3 className="text-base font-bold text-ink">
            {tt('Water here over 40 years (1984–2024)', 'এখানে ৪০ বছরের পানি (১৯৮৪–২০২৪)')}: {region?.label || ''}
          </h3>
          <p className="text-xs text-slate-500">
            {tt('Percentage of this area covered by open water each year (JRC Global Surface Water).', 'প্রতি বছর এই এলাকার কত শতাংশ খোলা পানিতে ঢাকা ছিল (JRC গ্লোবাল সারফেস ওয়াটার)।')}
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
                <XAxis dataKey="year" tickFormatter={localise} tick={{ fontSize: '0.875rem' }} />
                <YAxis tickFormatter={(v) => String(localise(`${v}%`))} domain={[0, 100]} tick={{ fontSize: '0.875rem' }} />
                <Tooltip labelFormatter={localise} formatter={(val: any) => [localise(`${val}%`), tt('Water coverage', 'পানির অংশ')]} />
                <Area type="monotone" dataKey="waterPct" stroke="#0e7490" strokeWidth={2.2} fill="url(#waterFill)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        ) : null}
        {annualData.length > 0 ? (
          <ChartTable
            lang={lang}
            caption={tt('Share of the area that was water, by year', 'বছরভিত্তিক এলাকার কত শতাংশ পানি ছিল')}
            columns={[{ key: 'year', label: tt('Year', 'বছর') }, { key: 'waterPct', label: tt('Water (% of area seen)', 'পানি (দেখা এলাকার %)') }]}
            rows={annualData}
          />
        ) : (
          <div className="h-32 rounded-xl bg-slate-50 border border-dashed border-slate-200 grid place-items-center text-xs text-slate-500">
            {tt('40-year satellite history is not available for this place.', 'এই জায়গার ৪০ বছরের স্যাটেলাইট ইতিহাস পাওয়া যায়নি।')}
          </div>
        )}
      </div>

      {/* CHIRPS v3 Rainfall Card */}
      <ChirpsRainfallCard region={region} lang={lang} />
    </div>
  );
}
