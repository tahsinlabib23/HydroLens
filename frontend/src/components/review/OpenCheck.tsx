import { useMemo, useState } from 'react';
import { Maximize2 } from 'lucide-react';
import { api } from '../../api/client';
import { say } from '../../i18n/localise';
import { useWorkspace } from '../../state/Workspace';
import type { AnalysisSummary } from '../../types/canalwatch';
import { dhakaIsoDate, formatAreaMetric, longDate } from '../../utils/format';
import { gradientOf, RADAR_STOPS, WATER_STOPS } from '../compare/palette.ts';
import { ChangeFigures } from '../map/workspace/ChangeFigures';
import { LegendMark } from '../map/workspace/LegendMark';
import { kindName, LOSS_AND_GAIN } from '../map/workspace/spotLook';
import { useShownCheck } from '../map/workspace/useShownCheck';
import { Choice } from '../ui/Choice';
import { SourceLine } from '../ui/Data';
import { Nothing, Problem, Waiting } from '../ui/Notes';
import { CheckNotes, CheckWarnings } from './CheckWarnings';
import { boundsOf, middleOf, viewOf } from './placeView.ts';
import { Print, PRINT_ASPECT } from './Print';
import { satelliteName } from './satelliteName';
import { SaveFile } from './SaveFile';
import { SavedChecks } from './SavedChecks';
import { scenesOfCheck, type ScenePair } from './scenesOfCheck';
import { useCloseUp } from './useCloseUp';

type Look = 'photo' | 'radar' | 'close';
/** Ground shown by the wide print, from side to side: a few times the place, but never so little that the coarse small picture blurs. */
const WIDE_M = { times: 3.2, least: 24_000, most: 40_000 };

/** As tall as the check that is coming, so that the page below does not jump. */
const Opening = ({ children }: { children: string }) => (
  <div className="min-h-[90svh]">
    <Waiting>{children}</Waiting>
  </div>
);

/** The check that is open, as two prints side by side, and a way to the other saved checks of the place. */
export function OpenCheck({ onNew }: { onNew: () => void }) {
  const { analyses, checksState, checksMessage, reloadChecks, activeRegion } = useWorkspace();
  const { check, failed } = useShownCheck();
  if (!activeRegion || (!analyses.length && (checksState === 'loading' || checksState === 'idle'))) return <Opening>{say('Fetching the saved checks…', 'সংরক্ষিত পর্যবেক্ষণ আনা হচ্ছে…')}</Opening>;
  if (checksState === 'error' && !analyses.length) return <Problem message={checksMessage} onRetry={reloadChecks} />;
  if (!analyses.length)
    return (
      <div className="flex flex-wrap items-center justify-between gap-6 border-y border-line py-7">
        <Nothing title={say('Nobody has compared pictures of this place yet.', 'এই এলাকার ছবি এখনো কেউ তুলনা করেননি।')}>
          {say('Make the first check: HydroLens can choose two clear pictures by itself.', 'প্রথম পর্যবেক্ষণটি করুন: HydroLens নিজেই দুটি পরিষ্কার ছবি বেছে নিতে পারে।')}
        </Nothing>
        <button type="button" onClick={onNew} className="btn btn-primary">
          {say('Make a check', 'পর্যবেক্ষণ করুন')}
        </button>
      </div>
    );
  return (
    <>
      {check ? <LightTable check={check} /> : failed ? <Problem message={say('This check could not be opened.', 'পর্যবেক্ষণটি খোলা যায়নি।')} onRetry={reloadChecks} /> : <Opening>{say('Opening the check…', 'পর্যবেক্ষণ খোলা হচ্ছে…')}</Opening>}
      <SavedChecks className="mt-10" />
    </>
  );
}

function LightTable({ check }: { check: AnalysisSummary }) {
  const { activeRegion, analysisGeoJson, selectedAnalysisId, goTo } = useWorkspace();
  const { waiting } = useShownCheck();
  const { photos, radar } = scenesOfCheck(check);
  const place = useMemo(() => boundsOf(activeRegion?.geometry_json), [activeRegion]);
  const [wanted, setWanted] = useState<Look>('photo');
  const [marked, setMarked] = useState(true);
  const [tries, setTries] = useState(0);
  const look: Look = (wanted === 'photo' && !photos) || (wanted === 'radar' && !radar) ? (radar ? 'radar' : 'photo') : wanted;
  const close = useCloseUp(check.id, look === 'close', tries);
  const bytes = Number((check as any).outputs?.raster_bytes) || null;
  const size = bytes ? say(`${Math.max(1, Math.round(bytes / 1_000_000))} MB`, `${Math.max(1, Math.round(bytes / 1_000_000))} মেগাবাইট`) : null;

  if (!place) return <Nothing title={say('The outline of this place is missing on the server.', 'সার্ভারে এই এলাকার সীমারেখা নেই।')} />;
  const pair: ScenePair | null = look === 'radar' ? radar : photos ?? radar;
  if (!pair) return <Nothing title={say('This check does not say which pictures it compared.', 'কোন ছবি তুলনা করা হয়েছে তা এই পর্যবেক্ষণে লেখা নেই।')} />;
  const wide = look === 'photo';
  const view = viewOf(place, PRINT_ASPECT, wide ? Math.min(WIDE_M.most, Math.max(WIDE_M.least, middleOf(viewOf(place, PRINT_ASPECT)).metres * WIDE_M.times)) : 0);
  const sharp = close.state === 'ready' ? (close.pictures.water ?? close.pictures.radar) : null;
  const ofWater = close.state === 'ready' && Boolean(close.pictures.water);
  const options: Array<{ value: Look; label: string }> = [
    ...(photos ? [{ value: 'photo' as const, label: say('Wide photo', 'চওড়া ছবি') }] : []),
    ...(radar ? [{ value: 'radar' as const, label: say('Radar', 'রাডার') }] : []),
    { value: 'close', label: size ? say(`Close-up, ${size}`, `কাছের ছবি, ${size}`) : say('Close-up', 'কাছের ছবি') },
  ];
  const fileName = `hydrolens-${check.region_id}-${dhakaIsoDate(check.after?.datetime, check.id)}`;
  const shapes = marked && check.id === selectedAnalysisId ? analysisGeoJson : null;
  const print = { regionId: check.region_id, place, view, framePlace: wide, instead: <NoSmallPicture look={look} close={close.state} onClose={() => setWanted('close')} /> };

  return (
    <div className={`transition-opacity duration-500 ${waiting ? 'opacity-60' : ''}`} aria-busy={waiting}>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <Choice label={say('Kind of picture', 'ছবির ধরন')} size="small" value={look} onChange={setWanted} options={options} className="max-[720px]:[&_button]:min-h-[40px]" />
        <label className="flex min-h-[40px] cursor-pointer items-center gap-2.5 text-sm font-semibold text-mist hover:text-foam">
          <input type="checkbox" checked={marked} onChange={(e) => setMarked(e.target.checked)} className="h-[18px] w-[18px] accent-accent" />
          {say('Mark the changes on the later picture', 'পরের ছবিতে বদলগুলো চিহ্নিত করুন')}
        </label>
      </div>
      <div className="mt-4 grid gap-3 sm:gap-4 md:grid-cols-2">
        <Print {...print} name={say('Earlier', 'আগে')} scene={pair.before} ready={look === 'close' ? sharp?.before : null} />
        <Print {...print} name={say('Later', 'পরে')} scene={pair.after} ready={look === 'close' ? sharp?.after : null} marks={shapes} />
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-8 gap-y-2 text-xs text-mist">
        <PictureNote look={look} close={close} ofWater={ofWater} onRetry={() => setTries((n) => n + 1)} />
        {marked && (
          <span className="flex flex-wrap items-center gap-x-5 gap-y-1">
            {(['loss', 'gain'] as const).map((kind) => (
              <span key={kind} className="flex items-center gap-2">
                <LegendMark {...LOSS_AND_GAIN[kind]} />
                {kindName(kind)}
              </span>
            ))}
          </span>
        )}
      </div>

      <div className="mt-8 grid gap-x-12 gap-y-8 lg:grid-cols-[320px_minmax(0,1fr)_250px]">
        <ChangeFigures metrics={check.metrics} withLocalUnits />
        <div>
          <CheckWarnings check={check} />
        </div>
        <div className="flex flex-col items-start gap-2.5 max-lg:flex-row max-lg:flex-wrap">
          <button type="button" onClick={() => goTo('compare')} className="btn btn-primary lg:w-full">
            <Maximize2 className="h-4 w-4" aria-hidden="true" />
            {say('Compare full screen', 'পুরো পর্দায় তুলনা করুন')}
          </button>
          <SaveFile key={`${check.id} pdf`} url={api.fileUrl.analysisReport(check.id)} fileName={`${fileName}-report.pdf`} name={say('Report as PDF', 'পিডিএফ রিপোর্ট')} />
          <SaveFile key={`${check.id} zip`} url={api.fileUrl.reviewBundle(check.id)} fileName={`${fileName}-review.zip`} name={say('All files as ZIP', 'সব ফাইল জিপ আকারে')} />
        </div>
      </div>
      <Finer check={check} radar={radar} />
    </div>
  );
}

/** Smaller findings of the check, and where everything comes from. */
function Finer({ check, radar }: { check: AnalysisSummary; radar: ScenePair | null }) {
  const m = check.metrics || {};
  const rows: Array<[string, string]> = [
    [say('New land that looks bare or built on', 'নতুন মাটি, যা দেখতে খালি বা নির্মিত'), formatAreaMetric(m.possible_bare_or_built_fill)],
    [say('Former water that looks covered by plants', 'আগের পানি, যা এখন গাছপালায় ঢাকা মনে হয়'), formatAreaMetric(m.possible_vegetation_blockage)],
  ];
  if (radar) {
    const db = (v: unknown) => (typeof v === 'number' ? v.toFixed(1) : '—');
    rows.push(
      [say('Part of the place the radar saw', 'রাডার এলাকার যতটা দেখেছে'), typeof check.data_quality?.radar_valid_overlap_percent === 'number' ? `${Math.round(check.data_quality.radar_valid_overlap_percent)}%` : '—'],
      [say('Radar echo, later picture (VV and VH, decibels)', 'রাডারের প্রতিধ্বনি, পরের ছবি (VV ও VH, ডেসিবেল)'), `${db(m.sar_after_mean_vv_db)} / ${db(m.sar_after_mean_vh_db)}`],
      [say('Change in the radar water index (SDWI)', 'রাডারের পানি-সূচকের বদল (SDWI)'), db(m.sar_sdwi_change_mean)],
      [say('Stronger radar echo: buildings, or rough and wet ground', 'রাডারের জোরালো প্রতিধ্বনি: স্থাপনা, বা এবড়োখেবড়ো ও ভেজা মাটি'), formatAreaMetric(m.possible_high_vv_structure_backscatter_change)],
    );
  }
  const names = [check.before, check.after].map((s) => (s ? satelliteName(s as any) : '')).filter(Boolean);
  return (
    <div className="mt-8 border-t border-hair pt-5">
      <dl className="grid gap-x-12 gap-y-3 sm:grid-cols-2">
        {rows.map(([label, value]) => (
          <div key={label} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 text-sm">
            <dt className="text-mist">{label}</dt>
            <dd className="tabular ml-auto text-right font-semibold text-foam">{value}</dd>
          </div>
        ))}
      </dl>
      <SourceLine
        className="mt-5 max-[720px]:[&_summary]:py-2"
        source={`Copernicus / USGS, ${[...new Set(names)].join(', ')}`}
        dates={say(`Pictures of ${longDate(check.before?.datetime)} and ${longDate(check.after?.datetime)}, compared on ${longDate(check.created_at)}`, `${longDate(check.before?.datetime)} ও ${longDate(check.after?.datetime)}-এর ছবি, তুলনা ${longDate(check.created_at)}`)}
        unit={say('Areas in hectares, decimal and katha', 'আয়তন হেক্টর, শতাংশ ও কাঠায়')}
        limits={<CheckNotes check={check} />}
      />
    </div>
  );
}

function PictureNote({ look, close, ofWater, onRetry }: { look: Look; close: ReturnType<typeof useCloseUp>; ofWater: boolean; onRetry: () => void }) {
  if (look === 'photo') return <p className="max-w-xl">{say('Natural colours. The thin frame is this place. Where a satellite picture ends, our own map picture shows in dark grey.', 'স্বাভাবিক রং। সরু ফ্রেমটি এই এলাকা। স্যাটেলাইটের ছবি যেখানে শেষ, সেখানে গাঢ় ধূসর রঙে আমাদের মানচিত্রের ছবি।')}</p>;
  if (look === 'radar') return <p className="max-w-xl">{say('Radar sees through cloud and at night. Water is blue, land is yellow to brown.', 'রাডার মেঘ ভেদ করে, রাতেও দেখে। পানি নীল, মাটি হলুদ থেকে বাদামি।')}</p>;
  if (close.state === 'loading')
    return <p role="status">{close.percent === null || close.percent >= 100 ? say('Drawing the close-up…', 'কাছের ছবি আঁকা হচ্ছে…') : say(`Fetching the close-up, ${close.percent}% there…`, `কাছের ছবি আনা হচ্ছে, ${close.percent}% এসেছে…`)}</p>;
  if (close.state === 'failed')
    return (
      <p role="alert" className="flex flex-wrap items-center gap-x-3 text-foam">
        {close.missing ? say('The file with the close-up is no longer on the server.', 'কাছের ছবির ফাইলটি আর সার্ভারে নেই।') : say('The close-up could not be read.', 'কাছের ছবি পড়া যায়নি।')}
        {!close.missing && (
          <button type="button" className="btn-text font-semibold" onClick={onRetry}>
            {say('Try again', 'আবার চেষ্টা করুন')}
          </button>
        )}
      </p>
    );
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
      <span>{ofWater ? say('Plants', 'গাছপালা') : say('Calm water', 'শান্ত পানি')}</span>
      <span aria-hidden="true" className="h-2 w-40 rounded-full" style={{ background: gradientOf(ofWater ? WATER_STOPS : RADAR_STOPS) }} />
      <span>{ofWater ? say('Sand, then shallow and deep water', 'বালু, তারপর অগভীর ও গভীর পানি') : say('Buildings, wet banks', 'স্থাপনা, ভেজা পাড়')}</span>
      {ofWater && <span className="text-haze">{say('Grey veil: cloud, not compared', 'ধূসর পর্দা: মেঘ, তুলনা হয়নি')}</span>}
    </div>
  );
}

function NoSmallPicture({ look, close, onClose }: { look: Look; close: string; onClose: () => void }) {
  if (look === 'close') return <p>{close === 'failed' ? say('No close-up', 'কাছের ছবি নেই') : say('Fetching the close-up…', 'কাছের ছবি আনা হচ্ছে…')}</p>;
  return (
    <>
      <p>{say('The archive keeps no small picture of this satellite.', 'ভান্ডারে এই স্যাটেলাইটের ছোট ছবি রাখা হয় না।')}</p>
      <button type="button" onClick={onClose} className="btn btn-sm btn-quiet mt-3 max-[720px]:min-h-[40px]">
        {say('Show the close-up', 'কাছের ছবি দেখান')}
      </button>
    </>
  );
}
