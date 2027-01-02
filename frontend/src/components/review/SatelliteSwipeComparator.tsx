import { useSimple } from '../../utils/viewMode';
import { useEffect, useState } from 'react';
import { CloudOff, MoveHorizontal, Radio, Satellite } from 'lucide-react';
import type { AnalysisSummary } from '../../types/canalwatch';
import { dhakaIsoDate } from '../../utils/format';

interface SatelliteSwipeComparatorProps {
  analysis: AnalysisSummary | null;
  regionId?: string | null;
}

type CompareMode = 'optical' | 'sar' | 'optical-vs-sar';

export function SatelliteSwipeComparator({ analysis, regionId }: SatelliteSwipeComparatorProps) {
  const before = analysis?.before as any;
  const after = analysis?.after as any;
  const sarBefore = (analysis as any)?.sar_before || (before?.collection === 'sentinel-1-rtc' ? before : null);
  const sarAfter = (analysis as any)?.sar_after || (after?.collection === 'sentinel-1-rtc' ? after : null);

  const isSarOnly = before?.collection === 'sentinel-1-rtc' || after?.collection === 'sentinel-1-rtc';
  const hasSarPair = Boolean(sarBefore?.id && sarAfter?.id);
  const hasOpticalPair = Boolean(!isSarOnly && before?.id && after?.id);

  const simple = useSimple();
  const [mode, setMode] = useState<CompareMode>(isSarOnly ? 'sar' : 'optical');
  const [splitPct, setSplitPct] = useState(50);
  const [leftError, setLeftError] = useState(false);
  const [rightError, setRightError] = useState(false);

  useEffect(() => {
    setMode(isSarOnly ? 'sar' : 'optical');
    setLeftError(false);
    setRightError(false);
  }, [analysis?.id, isSarOnly]);

  useEffect(() => {
    setLeftError(false);
    setRightError(false);
  }, [mode]);

  if (!analysis || !before?.id || !after?.id || !before?.collection || !after?.collection) {
    return null;
  }

  const effectiveRegionId = regionId || analysis.region_id || '';
  const sarPreviewUrl = (sceneId: string) =>
    `/api/v1/scenes/sentinel-1-rtc/${encodeURIComponent(sceneId)}/sar-preview?region_id=${encodeURIComponent(effectiveRegionId)}`;
  const opticalPreviewUrl = (col: string, id: string) =>
    `/api/v1/scenes/${encodeURIComponent(col)}/${encodeURIComponent(id)}/preview`;

  let leftUrl = '';
  let rightUrl = '';
  let leftLabel = '';
  let rightLabel = '';

  if (mode === 'sar' && hasSarPair) {
    leftUrl = sarPreviewUrl(sarBefore.id);
    rightUrl = sarPreviewUrl(sarAfter.id);
    leftLabel = `${simple ? 'BEFORE' : 'SAR BEFORE'} · ${dhakaIsoDate(sarBefore.datetime)}`;
    rightLabel = `${simple ? 'AFTER' : 'SAR AFTER'} · ${dhakaIsoDate(sarAfter.datetime)}`;
  } else if (mode === 'optical-vs-sar' && hasOpticalPair && sarAfter?.id) {
    leftUrl = opticalPreviewUrl(after.collection, after.id);
    rightUrl = sarPreviewUrl(sarAfter.id);
    leftLabel = `${simple ? 'PHOTO' : 'OPTICAL'} · ${dhakaIsoDate(after.datetime)}`;
    rightLabel = `${simple ? 'RADAR' : 'SAR RADAR'} · ${dhakaIsoDate(sarAfter.datetime)}`;
  } else {
    leftUrl =
      before.collection === 'sentinel-1-rtc'
        ? sarPreviewUrl(before.id)
        : opticalPreviewUrl(before.collection, before.id);
    rightUrl =
      after.collection === 'sentinel-1-rtc'
        ? sarPreviewUrl(after.id)
        : opticalPreviewUrl(after.collection, after.id);
    leftLabel = `BEFORE · ${dhakaIsoDate(before.datetime)}`;
    rightLabel = `AFTER · ${dhakaIsoDate(after.datetime)}`;
  }

  const showingSar = mode === 'sar' || mode === 'optical-vs-sar' || isSarOnly;

  return (
    <div className="bg-white border border-emerald-950/10 rounded-2xl p-5 shadow-sm space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {showingSar ? (
            <Radio className="w-4 h-4 text-cyan-600" />
          ) : (
            <Satellite className="w-4 h-4 text-brand-600" />
          )}
          <div>
            <h3 className="text-base font-bold text-ink">
              {showingSar
                ? 'Before and after: photo and radar'
                : 'Before and after satellite photos'}
            </h3>
            <p className="text-xs text-slate-500">
              {mode === 'optical-vs-sar'
                ? simple ? 'Left: normal photo. Right: radar, which sees through cloud.' : 'Compare Sentinel-2 optical imagery directly against cloud-penetrating Sentinel-1 C-band radar.'
                : `Drag the slider to compare ${leftLabel} against ${rightLabel}.`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {hasSarPair && hasOpticalPair && (
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs font-bold">
              <button
                type="button"
                onClick={() => setMode('optical')}
                className={`px-2.5 py-1 rounded-md transition ${
                  mode === 'optical' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {simple ? 'Photo' : 'Optical'}
              </button>
              <button
                type="button"
                onClick={() => setMode('sar')}
                className={`px-2.5 py-1 rounded-md transition inline-flex items-center gap-1 ${
                  mode === 'sar' ? 'bg-cyan-600 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <CloudOff className="w-3 h-3" />
                {simple ? 'Radar' : 'SAR Radar'}
              </button>
              <button
                type="button"
                onClick={() => setMode('optical-vs-sar')}
                className={`px-2.5 py-1 rounded-md transition ${
                  mode === 'optical-vs-sar' ? 'bg-brand-600 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {simple ? 'Photo ↔ radar' : 'Optical ↔ SAR'}
              </button>
            </div>
          )}
          {!simple && <div className="text-xs font-semibold text-slate-600 tabular-nums">Split: {splitPct}%</div>}
        </div>
      </div>

      {leftError && rightError ? (
        <div className="h-44 rounded-xl bg-slate-50 border border-dashed border-slate-200 grid place-items-center text-xs text-slate-500 px-4 text-center">
          Satellite preview is temporarily unavailable for this scene pair.
        </div>
      ) : (
        <div className="relative h-72 sm:h-80 w-full rounded-xl overflow-hidden bg-slate-900 select-none border border-slate-200">
          {!rightError ? (
            <img
              src={rightUrl}
              alt={rightLabel}
              onError={() => setRightError(true)}
              className="absolute inset-0 w-full h-full object-cover"
              draggable={false}
            />
          ) : (
            <div className="absolute inset-0 grid place-items-center text-xs text-slate-500">
              Right preview unavailable
            </div>
          )}

          <div
            className="absolute inset-0 overflow-hidden"
            style={{ clipPath: `inset(0 ${100 - splitPct}% 0 0)` }}
          >
            {!leftError ? (
              <img
                src={leftUrl}
                alt={leftLabel}
                onError={() => setLeftError(true)}
                className="w-full h-full object-cover"
                draggable={false}
              />
            ) : (
              <div className="w-full h-full grid place-items-center bg-slate-800 text-xs text-slate-500">
                Left preview unavailable
              </div>
            )}
          </div>

          <div
            className="absolute top-0 bottom-0 w-0.5 bg-white shadow-[0_0_8px_rgba(0,0,0,0.65)] pointer-events-none"
            style={{ left: `${splitPct}%` }}
          >
            <div className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-white text-slate-800 shadow-lg border border-slate-200 grid place-items-center">
              <MoveHorizontal className="w-4 h-4" />
            </div>
          </div>

          <div className="absolute top-3 left-3 px-2.5 py-1 rounded-md bg-slate-950/75 text-white text-xs font-bold pointer-events-none">
            {leftLabel}
          </div>
          <div className="absolute top-3 right-3 px-2.5 py-1 rounded-md bg-slate-950/75 text-white text-xs font-bold pointer-events-none">
            {rightLabel}
          </div>

          <input
            type="range"
            min={0}
            max={100}
            value={splitPct}
            onChange={(e) => setSplitPct(Number(e.target.value))}
            aria-label="Slide to compare before and after satellite imagery"
            className="absolute inset-0 w-full h-full opacity-0 cursor-ew-resize"
          />
        </div>
      )}

      {showingSar && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 bg-cyan-50/60 border border-cyan-200/70 rounded-lg px-3 py-1.5">
          <span className="font-bold text-cyan-900">{simple ? 'Radar colours:' : 'Sentinel-1 Dual-Pol Radar Key (100% Cloud-Penetrating):'}</span>
          <span className="inline-flex items-center gap-1">
            <i className="w-2.5 h-2.5 rounded-sm bg-blue-600 inline-block" /> Open water / monsoon flood
          </span>
          <span className="inline-flex items-center gap-1">
            <i className="w-2.5 h-2.5 rounded-sm bg-emerald-500 inline-block" /> Vegetation / char crops
          </span>
          <span className="inline-flex items-center gap-1">
            <i className="w-2.5 h-2.5 rounded-sm bg-amber-500 inline-block" /> Built fill / embankment / structures
          </span>
        </div>
      )}
    </div>
  );
}
