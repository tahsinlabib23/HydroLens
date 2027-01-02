import { useId, useState } from 'react';
import { ArrowRight, Printer } from 'lucide-react';
import { api } from '../../api/client';
import { say } from '../../i18n/localise';
import { useWorkspace } from '../../state/Workspace';
import type { AnalysisSummary } from '../../types/canalwatch';
import { dateRange, dhakaIsoDate, downloadBlob, longDate, pictureDate } from '../../utils/format';
import { useRemote } from '../../state/useRemote';
import { AreaDownloads } from '../area/AreaDownloads';
import { ChangeFigures } from '../map/workspace/ChangeFigures';
import { LegendMark } from '../map/workspace/LegendMark';
import { kindName, LOSS_AND_GAIN } from '../map/workspace/spotLook';
import { useShownCheck } from '../map/workspace/useShownCheck';
import { satelliteName } from '../review/satelliteName';
import { PlaceSelect } from '../shell/PlaceSelect';
import { Nothing, Problem, Waiting } from '../ui/Notes';
import { Sheet } from '../ui/Sheet';
import { comparedWords } from './comparedWords.ts';
import { FileRow, ReadyRow, useFileSize } from './FileRow';
import { HowSure } from './HowSure';
import { PlacePicture } from './PlacePicture';
import { useMarkedAreas } from './useMarkedAreas';

/** Reports of one satellite check: read it, print it, take the files, and see how sure it is. */
export function EvidenceModal() {
  const { closeDialog, openDialog, checksState, checksMessage, reloadChecks, analyses, activeRegion, goTo, placesState, placesMessage, reloadPlaces } = useWorkspace();
  const { check, waiting, failed } = useShownCheck();
  const loading = checksState === 'loading' || checksState === 'idle' || waiting;
  const nothing = !check && checksState === 'ready' && analyses.length === 0;
  return (
    <Sheet
      size={nothing ? 'medium' : 'wide'}
      title={say('Reports', 'রিপোর্ট')}
      intro={say('One satellite check, ready to read, to print or to open in map software.', 'একটি স্যাটেলাইট পর্যবেক্ষণ: পড়ুন, প্রিন্ট করুন বা মানচিত্রের সফটওয়্যারে খুলুন।')}
      onClose={closeDialog}
    >
      {!activeRegion ? (
        placesState === 'error' ? <Problem message={placesMessage} onRetry={reloadPlaces} /> : <Waiting>{say('Loading the places…', 'এলাকার তালিকা আনা হচ্ছে…')}</Waiting>
      ) : check ? (
        <OfCheck check={check} key={check.region_id} />
      ) : (
        <div className="max-w-md">
          <PlaceSelect />
          <div className="mt-6">
            {checksState === 'error' ? (
              <Problem message={checksMessage} onRetry={reloadChecks} />
            ) : failed ? (
              <Problem message={say('The details of this check could not be loaded.', 'এই পর্যবেক্ষণের বিস্তারিত আনা যায়নি।')} onRetry={reloadChecks} />
            ) : loading && (analyses.length > 0 || checksState !== 'ready') ? (
              <Waiting>{say('Loading the satellite check…', 'স্যাটেলাইট পর্যবেক্ষণ আনা হচ্ছে…')}</Waiting>
            ) : (
              <>
                <Nothing title={say('No satellite check here yet', 'এখানে এখনো কোনো স্যাটেলাইট পর্যবেক্ষণ নেই')}>
                  {say(
                    'A report is made from two satellite pictures of the place. Choose another place, or have two pictures compared now. That takes a few minutes.',
                    'রিপোর্ট তৈরি হয় এলাকার দুটি স্যাটেলাইট ছবি থেকে। অন্য একটি এলাকা বাছুন, অথবা এখনই দুটি ছবি তুলনা করান। কয়েক মিনিট লাগে।',
                  )}
                </Nothing>
                <button
                  type="button"
                  onClick={() => {
                    closeDialog();
                    goTo('review');
                  }}
                  className="btn btn-primary mt-5"
                >
                  {say('Make a satellite check', 'স্যাটেলাইট পর্যবেক্ষণ চালান')}
                </button>
              </>
            )}
          </div>
        </div>
      )}
      {activeRegion && <ForVisits key={activeRegion.id} placeId={activeRegion.id} />}
      <SawSomething onReport={() => openDialog('report')} onOpenData={() => openDialog('open-data')} />
    </Sheet>
  );
}

function OfCheck({ check }: { check: AnalysisSummary }) {
  const { activeRegion, openDialog } = useWorkspace();
  const { selectedAnalysisId } = useWorkspace();
  const marked = useMarkedAreas();
  // while the check that was just chosen is on its way the one before is shown: the marks must be its own
  const own = check.id === selectedAnalysisId;
  const { retry } = marked;
  const shapes = own ? marked.shapes : null;
  const shapesFailed = own && marked.failed;
  const [thumb, setThumb] = useState<string | null>(null);
  const raster = api.fileUrl.analysisRaster(check.id);
  const rasterBytes = useFileSize(raster);
  if (!activeRegion) return null;
  const name = (kind: string, ending: string) => `hydrolens-${check.region_id}-${dhakaIsoDate(check.after?.datetime, check.id)}-${kind}.${ending}`;
  const outlines = shapes?.features.length ?? 0;
  const heading = 'text-lg font-extrabold tracking-[-0.01em] text-foam';
  return (
    <div>
      <div className="grid gap-x-9 gap-y-6 md:grid-cols-[minmax(0,1.02fr)_minmax(0,1fr)]">
        <figure>
          <PlacePicture
            region={activeRegion}
            shapes={shapes}
            aspect={1.28}
            dots={900}
            pen={1.7}
            alt={say(`${activeRegion.label} from above, with the marked areas of this check`, `উপর থেকে ${activeRegion.label}, এই পর্যবেক্ষণের চিহ্নিত জায়গাসহ`)}
            scaleWords={(km) => say(`${km} km`, `${km} কিমি`)}
            onDrawn={(picture, ok) => setThumb(ok ? smallCopy(picture) : null)}
            className="rounded-[10px]"
          />
          <figcaption className="mt-2.5 flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-mist">
            {(['loss', 'gain'] as const).map((kind) => (
              <span key={kind} className="flex items-center gap-2">
                <LegendMark {...LOSS_AND_GAIN[kind]} />
                {kindName(kind)}
              </span>
            ))}
          </figcaption>
        </figure>
        <div>
          <div className="grid gap-3 lg:grid-cols-2">
            <PlaceSelect className="[&_select]:sm:!min-w-0" />
            <CheckSelect />
          </div>
          <p className="tabular mt-6 text-[26px] font-extrabold leading-tight tracking-[-0.02em] text-foam">{dateRange(check.before?.datetime, check.after?.datetime)}</p>
          <p className="mt-1.5 text-sm text-mist">
            {say('Pictures by', 'ছবি তুলেছে')} {[...new Set([satelliteName(check.before || {}), satelliteName(check.after || {})])].join(say(' and ', ' ও '))}
            {check.fusion?.used_sar === true && say(', with Sentinel-1 radar', ', সঙ্গে Sentinel-1 রাডার')}
          </p>
          <ChangeFigures metrics={check.metrics} withLocalUnits className="mt-6" />
          <Compared check={check} />
        </div>
      </div>

      <div className="mt-9 grid gap-x-10 gap-y-9 border-t border-hair pt-7 md:grid-cols-[minmax(0,1.02fr)_minmax(0,1fr)]">
        <section aria-labelledby="read-print">
          <h3 id="read-print" className={heading}>
            {say('Read or print', 'পড়ুন বা প্রিন্ট করুন')}
          </h3>
          <OnePage thumb={thumb} onOpen={() => openDialog('brief')} />
          <ul className="mt-2 border-t border-hair">
            <FileRow
              key={check.id}
              ending="PDF"
              name={say('Full report', 'পূর্ণ রিপোর্ট')}
              about={say('A summary in English and Bangla, then every measurement in English', 'ইংরেজি ও বাংলায় সারাংশ, তারপর ইংরেজিতে সব মাপ')}
              url={api.fileUrl.analysisReport(check.id)}
              fileName={name('report', 'pdf')}
            />
          </ul>
        </section>
        <section aria-labelledby="map-files">
          <h3 id="map-files" className={heading}>
            {say('Files for maps and analysis', 'মানচিত্র ও বিশ্লেষণের ফাইল')}
          </h3>
          <ul className="mt-1.5">
            <ReadyRow
              key={`shapes-${check.id}`}
              ending="GEO"
              name={say('Marked areas (GeoJSON)', 'চিহ্নিত জায়গা (GeoJSON)')}
              about={outlines ? say(`${outlines} outlines for QGIS or other map software`, `QGIS বা অন্য মানচিত্র সফটওয়্যারের জন্য ${outlines}টি সীমারেখা`) : say('Outlines for QGIS or other map software', 'QGIS বা অন্য মানচিত্র সফটওয়্যারের জন্য সীমারেখা')}
              onSave={() => downloadBlob(name('marked-areas', 'geojson'), JSON.stringify(shapes, null, 2), 'application/geo+json')}
              ready={outlines > 0}
              waiting={shapes ? say('Nothing was marked in this check.', 'এই পর্যবেক্ষণে কিছু চিহ্নিত হয়নি।') : shapesFailed ? say('The marked areas could not be loaded.', 'চিহ্নিত জায়গা আনা যায়নি।') : say('Loading…', 'আনা হচ্ছে…')}
              onRetry={shapesFailed ? retry : undefined}
            />
            <FileRow
              key={`raster-${check.id}`}
              ending="TIF"
              name={say('Satellite measurements (GeoTIFF)', 'স্যাটেলাইটের মাপ (GeoTIFF)')}
              about={say('Water, plant and bare-ground values for every dot of the picture. For map experts.', 'ছবির প্রতিটি বিন্দুর পানি, গাছপালা ও খোলা মাটির মান। মানচিত্র বিশেষজ্ঞদের জন্য।')}
              url={raster}
              fileName={name('measurements', 'tif')}
              bytes={rasterBytes}
            />
            <FileRow
              key={`all-${check.id}`}
              ending="ZIP"
              name={say('Everything together', 'সব একসঙ্গে')}
              about={say('The report, the marked areas, the measurements and the details, with a list to check that no file was changed.', 'রিপোর্ট, চিহ্নিত জায়গা, মাপ ও বিস্তারিত তথ্য। কোনো ফাইল বদলেছে কি না দেখার তালিকাও আছে।')}
              url={api.fileUrl.reviewBundle(check.id)}
              fileName={name('review', 'zip')}
              bytes={rasterBytes}
            />
          </ul>
        </section>
      </div>
      <div className="mt-8">
        <HowSure check={check} />
      </div>
    </div>
  );
}

function Compared({ check }: { check: AnalysisSummary }) {
  const words = comparedWords(check);
  if (!words) return null;
  const partly = (check.data_quality?.area_coverage_percent ?? 100) < 90;
  return <p className={`mt-5 text-sm leading-relaxed ${partly ? 'text-place-text' : 'text-mist'}`}>{say(words.en, words.bn)}</p>;
}

/** Which of the saved checks of the place. Newest first. */
function CheckSelect() {
  const { analyses, selectedAnalysisId, selectAnalysis } = useWorkspace();
  const id = useId();
  const newest = [...analyses].sort((a, b) => pictureDate(b).localeCompare(pictureDate(a)));
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-xs font-semibold text-mist">
        {say('Satellite check', 'স্যাটেলাইট পর্যবেক্ষণ')}
      </label>
      <select id={id} value={selectedAnalysisId || ''} onChange={(e) => selectAnalysis(e.target.value)} disabled={newest.length < 2} className="control !rounded-full !bg-tide font-semibold disabled:!opacity-100">
        {newest.map((a) => (
          <option key={a.id} value={a.id}>
            {say(`Up to ${longDate(pictureDate(a))}`, `${longDate(pictureDate(a))} পর্যন্ত`)}
          </option>
        ))}
      </select>
    </div>
  );
}

/** The one-page summary as the sheet of paper it will be. */
function OnePage({ thumb, onOpen }: { thumb: string | null; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} className="group mt-4 flex w-full items-center gap-6 rounded-xl text-left">
      <span aria-hidden="true" className="block h-[148px] w-[105px] shrink-0 -rotate-2 rounded-[2px] bg-foam p-[7px] shadow-[0_12px_30px_rgba(0,0,0,0.45)] transition-transform duration-500 ease-river group-hover:rotate-0">
        <span className="block h-[3px] w-6 rounded-full bg-accent" />
        <span className="mt-1.5 block h-[5px] w-14 rounded-full bg-accent-ink" />
        <span className="mt-2 flex gap-1.5">
          <span className="block h-[42px] flex-1 bg-shoal bg-cover bg-center" style={thumb ? { backgroundImage: `url(${thumb})` } : undefined} />
          <span className="flex w-5 flex-col justify-between py-0.5">
            <span className="block h-4 border border-loss bg-[repeating-linear-gradient(135deg,theme(colors.loss.DEFAULT)_0_1px,transparent_1px_3px)]" />
            <span className="block h-4 border border-gain bg-[repeating-linear-gradient(0deg,theme(colors.gain.DEFAULT)_0_1px,transparent_1px_3px)]" />
          </span>
        </span>
        <span className="mt-2 grid grid-cols-2 gap-x-2 gap-y-[3px]">
          {Array.from({ length: 14 }, (_, i) => (
            <span key={i} className="block h-[2px] rounded-full bg-shoal/35" style={{ width: `${[96, 88, 100, 78, 90, 96, 60][i % 7]}%` }} />
          ))}
        </span>
      </span>
      <span className="min-w-0">
        <span className="block text-[15px] font-bold leading-snug text-foam">{say('One-page summary', 'এক পাতার সারাংশ')}</span>
        <span className="mt-1 block text-[13px] leading-relaxed text-mist">{say('A4, in English and Bangla, with the picture and what to do next. To hand out or pin up.', 'A4 পাতা, ইংরেজি ও বাংলায়, ছবি ও করণীয়সহ। হাতে দিতে বা দেয়ালে লাগাতে।')}</span>
        <span className="btn btn-primary mt-3 !min-h-[42px] group-hover:bg-accent-strong">
          <Printer className="h-4 w-4" aria-hidden="true" />
          {say('Look and print', 'দেখুন ও প্রিন্ট করুন')}
        </span>
      </span>
    </button>
  );
}

/** Sheets for a walk along the bank and for meetings, when warnings have been worked out for the place. */
function ForVisits({ placeId }: { placeId: string }) {
  const area = useRemote(`visits:${placeId}`, () => api.getArea(`place:${placeId}`));
  if (!area.data || !(area.data.banks || area.data.ponds)) return null;
  return (
    <section className="mt-9 border-t border-hair pt-7">
      <h3 className="text-lg font-extrabold tracking-[-0.01em] text-foam">{say('For field visits and meetings', 'মাঠে দেখা ও সভার জন্য')}</h3>
      <AreaDownloads area={area.data} className="mt-1.5 gap-x-10 md:grid md:grid-cols-2" />
    </section>
  );
}

function SawSomething({ onReport, onOpenData }: { onReport: () => void; onOpenData: () => void }) {
  return (
    <>
    <p className="mt-8 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-hair pt-5 text-sm text-mist">
      {say('Saw something yourself? That is a different kind of report.', 'নিজে কিছু দেখেছেন? সেটি আলাদা রিপোর্ট।')}
      <button type="button" onClick={onReport} className="btn-text inline-flex items-center gap-1.5 font-semibold max-[720px]:min-h-[44px]">
        {say('Write a field report', 'মাঠের রিপোর্ট লিখুন')}
        <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </button>
    </p>
    <button type="button" onClick={onOpenData} className="btn-text mt-1 inline-flex items-center gap-1.5 text-sm font-semibold max-[720px]:min-h-[44px]">
      {say('Open data and addresses for map programs', 'উন্মুক্ত তথ্য ও মানচিত্রের প্রোগ্রামের ঠিকানা')}
      <ArrowRight className="h-4 w-4" aria-hidden="true" />
    </button>
    </>
  );
}

const THUMB = 200;
function smallCopy(picture: HTMLCanvasElement): string {
  const small = document.createElement('canvas');
  small.width = THUMB;
  small.height = Math.round((THUMB * picture.height) / picture.width);
  small.getContext('2d')!.drawImage(picture, 0, 0, small.width, small.height);
  return small.toDataURL('image/jpeg', 0.8);
}
