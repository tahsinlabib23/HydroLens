import { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CloudOff, Cpu, Download, Play, Radio, Search, Sparkles } from 'lucide-react';
import { api } from '../../api/client';
import { localise, say } from '../../i18n/localise';
import { followJob, modeName } from '../../utils/followJob';
import { ListenButton } from '../common/ListenButton';
import { areaLike } from '../../utils/everyday';
import { useSimple } from '../../utils/viewMode';
import { InfoTip } from '../common/InfoTip';
import { ChartTable } from '../common/ChartTable';
import type {
  AnalysisSummary,
  MLPredictionResponse,
  ModelStatusResponse,
  RegionItem,
  SpectralHistoryResponse,
} from '../../types/canalwatch';
import { dhakaIsoDate, formatAreaMetric, formatHectares } from '../../utils/format';
import { SatelliteSwipeComparator } from './SatelliteSwipeComparator';

interface SatelliteMLPanelProps {
  lang?: 'en' | 'bn';
  region: RegionItem | null;
  analysis: AnalysisSummary | null;
  mlResult: MLPredictionResponse | null;
  mlRunning: boolean;
  onRunMl: () => void;
  onAnalysisCreated: (analysisId: string, regionId: string) => void;
  candidateHistory: any;
  candidateHistoryLoading: boolean;
  candidateHistoryError?: string | null;
  onClearCandidateHistory: () => void;
}

export function SatelliteMLPanel({
  lang = 'en',
  region,
  analysis,
  mlResult,
  mlRunning,
  onRunMl,
  onAnalysisCreated,
  candidateHistory,
  candidateHistoryLoading,
  candidateHistoryError,
  onClearCandidateHistory,
}: SatelliteMLPanelProps) {
  const [modelStatus, setModelStatus] = useState<ModelStatusResponse | null>(null);
  const [spectral, setSpectral] = useState<SpectralHistoryResponse | null>(null);
  const [collection, setCollection] = useState('sentinel-2-l2a');
  const [startDate, setStartDate] = useState(() => dhakaIsoDate(new Date(Date.now() - 400 * 86_400_000).toISOString()));
  const [endDate, setEndDate] = useState(() => dhakaIsoDate(new Date().toISOString()));
  const [scenes, setScenes] = useState<Array<Record<string, any>>>([]);
  const [beforeId, setBeforeId] = useState('');
  const [afterId, setAfterId] = useState('');
  const [searching, setSearching] = useState(false);
  const [jobMessage, setJobMessage] = useState<string | null>(null);
  const [runningJob, setRunningJob] = useState(false);
  const [fusionRunning, setFusionRunning] = useState(false);
  const [fusionMessage, setFusionMessage] = useState<string | null>(null);

  const handleRunAutoFusion = async (mode: 'fusion' | 'sar') => {
    if (!region) return;
    setFusionRunning(true);
    setFusionMessage(
      mode === 'sar'
        ? `Looking for radar images (they see through cloud) for ${say(region.label, region.label_bn || region.label)}…`
        : `Matching photo and radar images for ${say(region.label, region.label_bn || region.label)}…`
    );
    try {
      const queued = await api.runAutoFusionAnalysis({
        region_id: region.id,
        mode,
        start_date: startDate,
        end_date: endDate,
        run_unet: true,
      });
      setFusionMessage(`Comparing ${modeName(queued.resolved_mode || mode)}…`);
      const st = await followJob(queued.job_id, setFusionMessage);
      const newId = st.result_json?.analysis_id || queued.analysis_id;
      if (newId) onAnalysisCreated(newId, region.id);
      setFusionMessage('Check finished');
    } catch (err: any) {
      setFusionMessage(err.message || 'Could not complete all-weather SAR fusion.');
    } finally {
      setFusionRunning(false);
    }
  };

  useEffect(() => {
    api.getModelStatus().then(setModelStatus).catch(() => {});
  }, []);

  useEffect(() => {
    if (!region) return;
    setSpectral(null);
    setScenes([]);
    setBeforeId('');
    setAfterId('');
    let cancelled = false;
    api.getSpectralHistory(region.id).then((d) => { if (!cancelled) setSpectral(d); }).catch(() => {});
    return () => { cancelled = true; };
  }, [region?.id]);

  const handleSearchScenes = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!region) return;
    setSearching(true);
    setJobMessage('Searching public satellite catalog…');
    try {
      const res = await api.searchScenes({
        region_id: region.id,
        collection,
        start: startDate,
        end: endDate,
        max_cloud: 40,
      });
      let list = res.scenes || [];
      setScenes(list);
      setBeforeId('');
      setAfterId('');
      let note = '';
      if (list.length >= 2 && collection !== 'landsat-c2-l2') {
        setJobMessage('Choosing two pictures that show the place clearly…');
        const pair = await api
          .getSuggestedPair({ region_id: region.id, collection, start: startDate, end: endDate })
          .catch(() => null);
        if (pair?.before && pair.after) {
          const { before, after } = pair;
          list = [...list, ...[before, after].filter((s) => !list.some((x) => x.id === s.id))].sort((a, b) =>
            String(b.datetime).localeCompare(String(a.datetime))
          );
          setScenes(list);
          setBeforeId(before.id);
          setAfterId(after.id);
          note = 'Two pictures from the same season that show the place well are chosen.';
        } else {
          note = 'No good pair was found. Choose two pictures from the same season yourself.';
        }
      }
      setJobMessage(`Found ${list.length} scene(s) for ${say(region.label, region.label_bn || region.label)}. ${note}`.trim());
    } catch (err: any) {
      setJobMessage(err.message || 'Scene search failed.');
    } finally {
      setSearching(false);
    }
  };

  const handleRunPairedAnalysis = async () => {
    if (!region || !beforeId || !afterId) return;
    setRunningJob(true);
    setJobMessage('Submitting paired-scene screening job…');
    try {
      const queued = await api.runAnalysisJob({
        region_id: region.id,
        before: { collection, id: beforeId },
        after: { collection, id: afterId },
      });
      const st = await followJob(queued.job_id, setJobMessage);
      const newId = st.result_json?.analysis_id || st.result_json?.id || queued.analysis_id;
      if (newId) onAnalysisCreated(newId, region.id);
      setJobMessage('Check finished');
    } catch (err: any) {
      setJobMessage(err.message || 'Could not complete analysis.');
    } finally {
      setRunningJob(false);
    }
  };

  const activeHistory = candidateHistory || spectral?.history;
  const chartData = (activeHistory?.points || [])
    .filter((p: any) => p.mndwi_mean != null || p.ndvi_mean != null || p.water_share_percent != null)
    .map((p: any) => ({
      period: p.period,
      MNDWI: p.mndwi_mean != null ? Number(Number(p.mndwi_mean).toFixed(3)) : null,
      NDVI: p.ndvi_mean != null ? Number(Number(p.ndvi_mean).toFixed(3)) : null,
      NDBI: p.ndbi_mean != null ? Number(Number(p.ndbi_mean).toFixed(3)) : null,
    }));

  const metrics = analysis?.metrics || {};
  const tt = (en: string, b: string) => (lang === 'bn' ? b : en);
  const simple = useSimple();
  // simple view names the lines by what they show, not by their index
  const LINES: Record<string, string> = simple
    ? { MNDWI: tt('Water', 'পানি'), NDVI: tt('Plants', 'গাছপালা'), NDBI: tt('Bare ground or buildings', 'খোলা মাটি বা ভবন') }
    : { MNDWI: 'MNDWI', NDVI: 'NDVI', NDBI: 'NDBI' };
  const size = (m: any) => [formatHectares(m?.area_hectares), areaLike(m?.area_hectares, lang)].filter(Boolean).join(', ');
  const canal = region?.module === 'canalwatch';
  const changeText = analysis
    ? tt(`From ${dhakaIsoDate(analysis.before?.datetime)} to ${dhakaIsoDate(analysis.after?.datetime)}. Water became land: ${size(metrics.water_to_land_change)}. Land became water: ${size(metrics.new_water_extent)}. ${canal ? 'The cause is not confirmed. ' : ''}Check on the ground.`,
      `${dhakaIsoDate(analysis.before?.datetime)} থেকে ${dhakaIsoDate(analysis.after?.datetime)}। পানি থেকে মাটি: ${size(metrics.water_to_land_change)}। মাটি থেকে পানি: ${size(metrics.new_water_extent)}। ${canal ? 'কারণ নিশ্চিত নয়। ' : ''}মাঠে যাচাই করুন।`)
    : '';

  return (
    <div className="space-y-5">
      {/* PyTorch U-Net ML Banner */}
      {!simple && <div className="bg-white border border-emerald-950/10 rounded-2xl p-5 shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-violet-100 text-violet-700 grid place-items-center shrink-0">
            <Cpu className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-bold text-ink">
                AI check of land and water
              </h3>
              <span className="px-2 py-0.5 rounded-full bg-violet-100 text-violet-800 text-2xs font-bold">
                AI model
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Automatically classifies open water, bare earth/built fill, and vegetation blockage from 10 m satellite imagery. Outputs are early indicators—confirm on the ground.
            </p>
            {(mlResult?.caveat?.startsWith('Radar') ? mlResult.caveat : modelStatus?.sar_label_caveat) && (
              <p className="mt-2 text-xs leading-snug text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                <strong>Radar model caveat:</strong>{' '}
                {mlResult?.caveat?.startsWith('Radar') ? mlResult.caveat : modelStatus?.sar_label_caveat}
              </p>
            )}
            {modelStatus && (
              <div className="mt-2 flex flex-wrap gap-2 text-xs">
                <span className="px-2 py-0.5 rounded-full bg-violet-50 text-violet-800 font-semibold border border-violet-200">
                  AI Engine: {modelStatus.pytorch_available === false ? 'Unavailable' : 'Ready'}
                </span>
                {mlResult?.model_type && (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 font-semibold border border-emerald-200">
                    Last run: {mlResult.model_type}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
        <button
          type="button"
          disabled={!analysis || mlRunning}
          onClick={onRunMl}
          className="px-4 py-2 rounded-xl bg-violet-600 text-white text-xs font-bold hover:bg-violet-700 disabled:opacity-45 inline-flex items-center gap-2 shadow-sm"
        >
          <Sparkles className="w-4 h-4" />
          {mlRunning ? 'Running AI scan…' : 'Run AI Scan on Current Scene'}
        </button>
      </div>}

      {/* PyTorch U-Net Baseline vs. Active Champion Benchmark */}
      {(() => {
        const allAblations = modelStatus?.unet_ablation || [];
        if (simple || !allAblations.length) return null;
        const activeCkpt = modelStatus?.unet_checkpoint;
        const baseline = allAblations[0];
        const champion =
          allAblations.find((e) => e.checkpoint === activeCkpt) ||
          allAblations[allAblations.length - 1];
        const featured =
          champion && baseline && champion.checkpoint !== baseline.checkpoint
            ? [baseline, champion]
            : [champion || baseline];
        const modelBars = featured.map((e) => ({
          name: e.checkpoint === activeCkpt ? `${e.version} ★` : e.version,
          'Practice score (%)': e.val_miou != null ? Number((e.val_miou * 100).toFixed(1)) : null,
          'Test score (%)': e.test_miou != null ? Number((e.test_miou * 100).toFixed(1)) : null,
          'Test Pixel Acc (%)': e.test_pixel_accuracy != null ? Number((e.test_pixel_accuracy * 100).toFixed(1)) : null,
        }));
        const miouDelta =
          featured.length === 2 &&
          champion?.test_miou != null &&
          baseline?.test_miou != null
            ? (champion.test_miou - baseline.test_miou) * 100
            : null;
        const vegBase = baseline?.per_class_iou?.vegetation_blockage;
        const vegChamp = champion?.per_class_iou?.vegetation_blockage;
        const vegDelta =
          featured.length === 2 && vegChamp != null && vegBase != null
            ? (vegChamp - vegBase) * 100
            : null;
        const activeShort = activeCkpt?.includes('v4')
          ? 'v4'
          : activeCkpt?.includes('v3')
          ? 'v3'
          : activeCkpt?.includes('v2')
          ? 'v2'
          : 'Active';

        return (
          <div className="bg-white border border-emerald-950/10 rounded-2xl p-5 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-ink inline-flex items-center gap-1.5">
                  {tt(`How accurate the AI is: first model vs. current ${activeShort}`, `এআই কতটা নির্ভুল: প্রথম মডেল বনাম বর্তমান ${activeShort}`)}
                  <InfoTip text={tt("How well the AI's map of water, bare earth, buildings and plants matches a reference land-cover map (ESA WorldCover). 100% would be a perfect match. (mIoU)", 'এআই-এর পানি, খোলা মাটি, ভবন ও উদ্ভিদের মানচিত্র একটি সাধারণ ভূমি-আবরণ মানচিত্রের (ESA WorldCover) সাথে কতটা মেলে। ১০০% মানে পুরোপুরি মিল। (mIoU)')} />
                </h3>
                <p className="text-xs font-semibold text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 mt-1">
                  {tt('This score is for general land cover, not canal filling. On 32 hand-checked filled canal points this AI caught none, so use the "water signal dropped" and pond-loss results for filling.',
                    'এই স্কোর সাধারণ ভূমি-আবরণের জন্য, খাল ভরাটের জন্য নয়। হাতে যাচাই করা ৩২টি ভরাট খালের বিন্দুর একটিও এই এআই ধরতে পারেনি; ভরাটের জন্য "পানির সংকেত কমেছে" ও পুকুর হারানোর ফল দেখুন।')}
                </p>
                <p className="text-xs text-slate-500">
                  Higher % means the AI tells water, buildings and plants apart better on images it has not seen. Model in use:{' '}
                  <strong>{activeCkpt || '—'}</strong>
                </p>
              </div>
              {miouDelta != null && miouDelta > 0 && (
                <div className="flex flex-wrap gap-1.5 text-xs">
                  <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 font-bold border border-emerald-200">
                    +{miouDelta.toFixed(1)} points more accurate
                  </span>
                  {vegDelta != null && vegDelta > 0 && (
                    <span className="px-2.5 py-0.5 rounded-full bg-teal-50 text-teal-800 font-bold border border-teal-200">
                      +{vegDelta.toFixed(1)} points better at spotting plant-choked water
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-[1fr_290px] gap-4 items-center">
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={modelBars}
                    margin={{ top: 8, right: 16, left: -12, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="name" tickFormatter={localise} tick={{ fontSize: '0.875rem' }} />
                    <YAxis domain={[0, 100]} tickFormatter={(v) => String(localise(`${v}%`))} tick={{ fontSize: '0.875rem' }} />
                    <Tooltip labelFormatter={localise} formatter={(v: any, n: any) => [localise(v), localise(n)]} />
                    <Legend formatter={(v: any) => localise(v)} wrapperStyle={{ fontSize: '0.875rem' }} />
                    <Bar dataKey="Practice score (%)" fill="#7c3aed" radius={[4, 4, 0, 0]} maxBarSize={48} />
                    <Bar dataKey="Test score (%)" fill="#0e7490" radius={[4, 4, 0, 0]} maxBarSize={48} />
                    <Bar dataKey="Test Pixel Acc (%)" fill="#0e5f4d" radius={[4, 4, 0, 0]} maxBarSize={48} />
                  </BarChart>
                </ResponsiveContainer>
                <ChartTable
                  lang={lang}
                  caption={tt('Model scores by version', 'সংস্করণ অনুযায়ী মডেলের স্কোর')}
                  columns={[
                    { key: 'name', label: tt('Model version (★ = in use)', 'মডেল সংস্করণ (★ = ব্যবহৃত)') },
                    { key: 'Practice score (%)', label: tt('Practice score (%)', 'অনুশীলনের স্কোর (%)') },
                    { key: 'Test score (%)', label: tt('Test score (%)', 'পরীক্ষার স্কোর (%)') },
                    { key: 'Test Pixel Acc (%)', label: tt('Pixels right in test (%)', 'পরীক্ষায় সঠিক পিক্সেল (%)') },
                  ]}
                  rows={modelBars}
                />
              </div>

              <div className="space-y-2.5">
                {featured.map((e) => {
                  const isActive = e.checkpoint === activeCkpt;
                  const vegIou = e.per_class_iou?.vegetation_blockage;
                  return (
                    <div
                      key={e.checkpoint}
                      className={`p-3.5 rounded-xl border text-xs space-y-1.5 ${
                        isActive
                          ? 'bg-emerald-50/60 border-emerald-300/90 shadow-sm'
                          : 'bg-slate-50 border-slate-200/80'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-900">{e.version}</span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-2xs font-extrabold ${
                            isActive
                              ? 'bg-emerald-800 text-white'
                              : 'bg-slate-200 text-slate-700'
                          }`}
                        >
                          {isActive ? 'Active' : 'Baseline'}
                        </span>
                      </div>
                      <div className="text-slate-600 flex justify-between">
                        <span>Practice score:</span>
                        <strong>{e.val_miou != null ? `${(e.val_miou * 100).toFixed(1)}%` : '—'}</strong>
                      </div>
                      <div className="text-slate-600 flex justify-between">
                        <span>Test score (new images):</span>
                        <strong className={isActive ? 'text-emerald-800' : ''}>
                          {e.test_miou != null ? `${(e.test_miou * 100).toFixed(1)}%` : '—'}
                        </strong>
                      </div>
                      <div className="text-slate-600 flex justify-between">
                        <span>Held-out Pixel Acc:</span>
                        <strong>
                          {e.test_pixel_accuracy != null ? `${(e.test_pixel_accuracy * 100).toFixed(1)}%` : '—'}
                        </strong>
                      </div>
                      {vegIou != null && (
                        <div className="text-slate-600 flex justify-between pt-1 border-t border-slate-200/70">
                          <span>Spotting plant-choked water:</span>
                          <strong className={isActive ? 'text-teal-800' : ''}>
                            {(vegIou * 100).toFixed(1)}%
                          </strong>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        );
      })()}

      {/* All-Weather Monsoon Sentinel-1 SAR + Optical Fusion Card */}
      {!simple && <div className="bg-gradient-to-r from-cyan-50/80 via-white to-emerald-50/70 border border-cyan-900/15 rounded-2xl p-5 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-cyan-100 text-cyan-800 grid place-items-center shrink-0">
              <Radio className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-bold text-ink">
                  Radar and photo check (works through cloud)
                </h3>
                <span className="px-2 py-0.5 rounded-full bg-cyan-700 text-white text-2xs font-extrabold">
                  Cloud-Proof
                </span>
              </div>
              <p className="text-xs text-slate-600 mt-0.5">
                Radar sees through monsoon clouds when normal satellite photos are blocked.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!region || fusionRunning}
              onClick={() => handleRunAutoFusion('fusion')}
              className="px-3.5 py-2 rounded-xl bg-cyan-700 text-white text-xs font-bold hover:bg-cyan-800 disabled:opacity-45 inline-flex items-center gap-1.5 shadow-sm"
            >
              <Radio className="w-3.5 h-3.5" />
              {fusionRunning ? 'Working…' : 'Check with photo + radar'}
            </button>
            <button
              type="button"
              disabled={!region || fusionRunning}
              onClick={() => handleRunAutoFusion('sar')}
              className="px-3.5 py-2 rounded-xl border border-cyan-700/30 bg-white text-cyan-900 text-xs font-bold hover:bg-cyan-50 disabled:opacity-45 inline-flex items-center gap-1.5"
            >
              <CloudOff className="w-3.5 h-3.5" />
              Radar only (works in cloud)
            </button>
          </div>
        </div>

        {(analysis as any)?.radar && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 text-xs">
            <div className="p-2.5 rounded-xl bg-white/90 border border-cyan-200/70">
              <div className="text-2xs font-bold text-cyan-800">Area covered by radar</div>
              <div className="font-extrabold text-slate-900 mt-0.5">
                {(analysis as any).radar.valid_sar_coverage_percent ?? '—'}%
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-white/90 border border-cyan-200/70">
              <div className="text-2xs font-bold text-cyan-800">Radar signal strength</div>
              <div className="font-extrabold text-slate-900 mt-0.5">
                {(analysis as any).radar.vv_after_mean_db ?? '—'} / {(analysis as any).radar.vh_after_mean_db ?? '—'}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-white/90 border border-cyan-200/70">
              <div className="text-2xs font-bold text-cyan-800">Radar Water Shift</div>
              <div className="font-extrabold text-slate-900 mt-0.5">
                {(analysis as any).radar.sdwi_change_mean ?? '—'}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-white/90 border border-cyan-200/70">
              <div className="text-2xs font-bold text-cyan-800">New Built / Fill Radar Area</div>
              <div className="font-extrabold text-slate-900 mt-0.5">
                {formatAreaMetric((analysis as any).radar.high_vv_structure_gain)}
              </div>
            </div>
          </div>
        )}

        {fusionMessage && (
          <div className="text-xs px-3 py-2 rounded-lg bg-white border border-cyan-200 text-cyan-950 font-medium">
            {fusionMessage}
          </div>
        )}
      </div>}

      {/* Before / After Satellite Swipe Comparator */}
      <SatelliteSwipeComparator analysis={analysis} regionId={region?.id} />

      {/* Analysis Metrics Grid */}
      {analysis && (
        <div className="bg-white border border-emerald-950/10 rounded-2xl p-5 shadow-sm space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-ink">
                What changed, {dhakaIsoDate(analysis.before?.datetime)} →{' '}
                {dhakaIsoDate(analysis.after?.datetime)}
              </h3>
              {!simple && <p className="text-xs text-slate-500">
                {analysis.before?.collection || 'Satellite'} · Status: {analysis.status}
              </p>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <ListenButton lang={lang === 'bn' ? 'bn' : 'en'} about={tt('what changed', 'কী বদলেছে')} text={changeText} />
              <a
                href={`/api/v1/analyses/${encodeURIComponent(analysis.id)}/report.pdf`}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:border-brand-600 hover:text-brand-700 inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                PDF Report
              </a>
              {!simple && <a
                href={`/api/v1/analyses/${encodeURIComponent(analysis.id)}/review-bundle.zip`}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:border-brand-600 hover:text-brand-700 inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                ZIP Bundle
              </a>}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-3 rounded-xl bg-red-50/70 border border-red-200/70">
              <div className="text-xs font-bold text-red-800">Water → Land change</div>
              <div className="text-sm font-extrabold text-slate-900 mt-1">
                {simple ? formatHectares(metrics.water_to_land_change?.area_hectares) : formatAreaMetric(metrics.water_to_land_change)}
              </div>
              <div className="text-xs text-slate-700">{areaLike(metrics.water_to_land_change?.area_hectares, lang)}</div>
            </div>
            <div className="p-3 rounded-xl bg-cyan-50/70 border border-cyan-200/70">
              <div className="text-xs font-bold text-cyan-800">New water extent</div>
              <div className="text-sm font-extrabold text-slate-900 mt-1">
                {simple ? formatHectares(metrics.new_water_extent?.area_hectares) : formatAreaMetric(metrics.new_water_extent)}
              </div>
              <div className="text-xs text-slate-700">{areaLike(metrics.new_water_extent?.area_hectares, lang)}</div>
            </div>
            <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200/70">
              <div className="text-xs font-bold text-amber-800">Possible vegetation / sediment</div>
              <div className="text-sm font-extrabold text-slate-900 mt-1">
                {simple ? formatHectares(metrics.possible_vegetation_blockage?.area_hectares) : formatAreaMetric(metrics.possible_vegetation_blockage)}
              </div>
              <div className="text-xs text-slate-700">{areaLike(metrics.possible_vegetation_blockage?.area_hectares, lang)}</div>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <div className="text-xs font-bold text-slate-700">Possible bare / built fill</div>
              <div className="text-sm font-extrabold text-slate-900 mt-1">
                {simple ? formatHectares(metrics.possible_bare_or_built_fill?.area_hectares) : formatAreaMetric(metrics.possible_bare_or_built_fill)}
              </div>
              <div className="text-xs text-slate-700">{areaLike(metrics.possible_bare_or_built_fill?.area_hectares, lang)}</div>
            </div>
          </div>
        </div>
      )}

      {/* Interactive 24-Month Spectral History Chart (Recharts) */}
      <div className="bg-white border border-emerald-950/10 rounded-2xl p-5 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-ink">
              {candidateHistory
                ? `Spot #${Number(candidateHistory.feature_index) + 1} · water and plants over 2 years`
                : `2-Year Water & Vegetation Trend · ${region?.label || ''}`}
            </h3>
            <p className="text-xs text-slate-500">
              {candidateHistoryLoading
                ? 'Loading monthly satellite trend for this spot…'
                : 'Blue = water · Green = plants or water hyacinth · Red = concrete or bare earth. Point at a month to see the values.'}
            </p>
            {candidateHistoryError && (
              <p role="alert" className="mt-1 text-xs px-3 py-2 rounded-xl bg-red-50 border border-red-200 text-red-800">{candidateHistoryError}</p>
            )}
          </div>
          {candidateHistory && (
            <button
              type="button"
              onClick={onClearCandidateHistory}
              className="px-3 py-1 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Back to whole-area average
            </button>
          )}
        </div>

        {chartData.length > 0 ? (
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData} margin={{ top: 8, right: 16, left: -12, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="period" tickFormatter={localise} tick={{ fontSize: '0.875rem' }} />
                <YAxis domain={[-1, 1]} tickFormatter={localise} tick={{ fontSize: '0.875rem' }} />
                <Tooltip labelFormatter={localise} formatter={(v: any, n: any) => [localise(v), localise(n)]} />
                <Legend formatter={(v: any) => localise(v)} wrapperStyle={{ fontSize: '0.875rem' }} />
                <Line type="monotone" dataKey="MNDWI" name={LINES.MNDWI} stroke="#0e7490" strokeWidth={2.2} dot={{ r: 3 }} connectNulls />
                <Line type="monotone" dataKey="NDVI" name={LINES.NDVI} stroke="#15803d" strokeWidth={2} dot={{ r: 2.5 }} connectNulls />
                <Line type="monotone" dataKey="NDBI" name={LINES.NDBI} stroke="#c93e2e" strokeWidth={1.8} dot={{ r: 2.5 }} connectNulls />
              </LineChart>
            </ResponsiveContainer>
          </div>
        ) : null}
        {chartData.length > 0 ? (
          <ChartTable
            lang={lang}
            caption={tt('Monthly satellite readings for this spot', 'এই জায়গার মাসিক স্যাটেলাইট মান')}
            columns={[
              { key: 'period', label: tt('Month', 'মাস') },
              { key: 'MNDWI', label: simple ? tt('Water (higher = wetter)', 'পানি (বেশি = বেশি পানি)') : tt('Water (MNDWI, higher = wetter)', 'পানি (MNDWI, বেশি = বেশি পানি)') },
              { key: 'NDVI', label: simple ? tt('Plants (higher = greener)', 'উদ্ভিদ (বেশি = বেশি সবুজ)') : tt('Plants (NDVI, higher = greener)', 'উদ্ভিদ (NDVI, বেশি = বেশি সবুজ)') },
              { key: 'NDBI', label: simple ? tt('Buildings or bare ground (higher = more)', 'ভবন বা খোলা মাটি (বেশি = বেশি)') : tt('Built / bare (NDBI, higher = more concrete or soil)', 'নির্মিত / খোলা মাটি (NDBI, বেশি = বেশি পাকা বা মাটি)') },
            ]}
            rows={chartData}
          />
        ) : (
          <div className="h-36 rounded-xl bg-slate-50 border border-dashed border-slate-200 grid place-items-center text-xs text-slate-500">
            {tt('No 2-year water history is loaded here yet. Press “Water over 2 years” beside a change under the map.', 'এখানে ২ বছরের পানির ইতিহাস এখনো আনা হয়নি। মানচিত্রের নিচে কোনো পরিবর্তনের পাশে “২ বছরে পানি” চাপুন।')}
          </div>
        )}
      </div>

      {/* Satellite Catalog Search & Paired Runner */}
      {!simple && <div className="bg-white border border-emerald-950/10 rounded-2xl p-5 shadow-sm space-y-4">
        <div>
          <h3 className="text-base font-bold text-ink">Compare any two dates</h3>
          <p className="text-xs text-slate-500">
            Search public Sentinel-2, Landsat, or cloud-proof Sentinel-1 radar imagery for {region?.label || 'this site'}.
          </p>
        </div>

        <form onSubmit={handleSearchScenes} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
          <label className="block text-xs font-semibold text-slate-700">
            Sensor collection
            <select
              value={collection}
              onChange={(e) => {
                setCollection(e.target.value);
                setScenes([]); // pictures found for the other satellite do not belong to this one
                setBeforeId('');
                setAfterId('');
                setJobMessage(null);
              }}
              className="mt-1 w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs"
            >
              <option value="sentinel-2-l2a">Sentinel-2 L2A (10m optical)</option>
              <option value="landsat-c2-l2">Landsat C2 L2 (30m optical)</option>
              <option value="sentinel-1-rtc">Sentinel-1 RTC (SAR radar)</option>
            </select>
          </label>
          <label className="block text-xs font-semibold text-slate-700">
            Start date
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="mt-1 w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs"
            />
          </label>
          <label className="block text-xs font-semibold text-slate-700">
            End date
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="mt-1 w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs"
            />
          </label>
          <button
            type="submit"
            disabled={searching}
            className="h-9 px-4 rounded-lg bg-brand-600 text-white text-xs font-bold hover:bg-brand-700 disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
          >
            <Search className="w-3.5 h-3.5" />
            {searching ? 'Searching…' : 'Search scenes'}
          </button>
        </form>

        {scenes.length >= 2 && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end pt-2 border-t border-slate-100">
            <label className="block text-xs font-semibold text-slate-700">
              Before (reference) scene
              <select
                value={beforeId}
                onChange={(e) => setBeforeId(e.target.value)}
                className="mt-1 w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs"
              >
                <option value="">Choose a picture…</option>
                {scenes.map((s) => (
                  <option key={s.id} value={s.id}>
                    {dhakaIsoDate(s.datetime)} · cloud {s.cloud_cover == null ? '—' : Math.round(s.cloud_cover)}%
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              After (comparison) scene
              <select
                value={afterId}
                onChange={(e) => setAfterId(e.target.value)}
                className="mt-1 w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs"
              >
                <option value="">Choose a picture…</option>
                {scenes.map((s) => (
                  <option key={s.id} value={s.id}>
                    {dhakaIsoDate(s.datetime)} · cloud {s.cloud_cover == null ? '—' : Math.round(s.cloud_cover)}%
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              disabled={runningJob || !beforeId || !afterId}
              onClick={handleRunPairedAnalysis}
              className="h-9 px-4 rounded-lg bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
            >
              <Play className="w-3.5 h-3.5" />
              {runningJob ? 'Processing…' : 'Compare Selected Dates'}
            </button>
          </div>
        )}

        {jobMessage && (
          <div className="text-xs px-3 py-2 rounded-lg bg-slate-100 text-slate-700 font-medium">{jobMessage}</div>
        )}
      </div>}
      {simple && (
        <p className="text-sm text-ink-soft">
          {tt('Want the AI check, radar pictures or to compare other dates? Choose “Expert” at the top.', 'এআই দিয়ে দেখা, রাডার ছবি বা অন্য তারিখ তুলনা করতে চান? উপরে “বিশেষজ্ঞ” বাছুন।')}
        </p>
      )}
    </div>
  );
}
