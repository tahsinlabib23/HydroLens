import { useState } from 'react';
import { ArrowRight, Download, TriangleAlert, Volume2 } from 'lucide-react';
import { api } from '../../../api/client';
import { say } from '../../../i18n/localise';
import { useWorkspace } from '../../../state/Workspace';
import type { RegionItem } from '../../../types/canalwatch';
import { dhakaIsoDate, longDate } from '../../../utils/format';
import { Nothing, Problem, Waiting } from '../../ui/Notes';
import { SourceLine } from '../../ui/Data';
import { SaveFile } from '../../review/SaveFile';
import { Sheet } from '../../ui/Sheet';
import { AiSecondLook } from './AiSecondLook';
import { ComparedBar, ChangeFigures } from './ChangeFigures';
import { MarkedSpots, type ShowSpot } from './MarkedSpots';
import { Nearby } from './Nearby';
import { useShownCheck } from './useShownCheck';

/** The label is "Sariakandi · Jamuna": the place first, then its river or town. */
export const namesOf = (region: RegionItem): [name: string, water: string] => {
  const [name, ...rest] = region.label.split(' · ');
  return [name, rest.join(' · ')];
};

/** Everything that is known about the open place from its satellite check, as one sheet to read from top to bottom. */
export function AreaFacts({ onShowSpot }: { onShowSpot: ShowSpot }) {
  const { activeRegion, activeModule, checksState, checksMessage, reloadChecks, goTo, exportGeoJson, analysisGeoJson, placesState } = useWorkspace();
  const { check, waiting, failed, lossHa, gainHa, comparedPercent, byRadar } = useShownCheck();
  const [allSpots, setAllSpots] = useState(false);
  if (!activeRegion) return placesState === 'loading' ? <Waiting>{say('Fetching the watched places…', 'নজরদারির জায়গা আনা হচ্ছে…')}</Waiting> : null;

  const canal = activeModule === 'canalwatch';
  const before = longDate(check?.before?.datetime);
  const after = longDate(check?.after?.datetime);
  const loss = `${lossHa === null ? '—' : Math.round(lossHa * 10) / 10}`;
  const gain = `${gainHa === null ? '—' : Math.round(gainHa * 10) / 10}`;
  const section = 'mt-5 border-t border-line pt-4';
  const heading = 'text-sm font-bold text-foam';

  return (
    <div>
      {activeRegion.caution && (
        <p role="note" className="mb-4 flex gap-2.5 text-[13px] font-semibold leading-relaxed text-place-text">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          {say(activeRegion.caution, activeRegion.caution_bn || activeRegion.caution)}
        </p>
      )}

      {check ? (
        <div aria-busy={waiting} className={`transition-opacity duration-300 ${waiting ? 'opacity-50' : ''}`}>
          <p className="text-[14px] leading-[1.6] text-mist first-letter:uppercase">
            {before && after && (
              <>
                {say('Between ', '')}
                <span className="whitespace-nowrap font-semibold text-foam">{before}</span> {say('and', 'থেকে')}{' '}
                <span className="whitespace-nowrap font-semibold text-foam">{after}</span>
                {say(', ', ' তারিখের মধ্যে ')}
              </>
            )}
            {canal
              ? say(
                  `about ${loss} hectares lost their water in the satellite pictures. The cause is not known: dry season, water plants or filling. About ${gain} hectares show new water.`,
                  `স্যাটেলাইটের ছবিতে প্রায় ${loss} হেক্টরে আর পানি দেখা যায়নি। কারণ জানা নেই: শুকনো মৌসুম, জলজ গাছ বা ভরাট হতে পারে। প্রায় ${gain} হেক্টরে নতুন পানি দেখা গেছে।`,
                )
              : say(
                  `about ${loss} hectares of water became land, often new sand or a char. About ${gain} hectares of land became water, at the bank or on a char.`,
                  `স্যাটেলাইটের ছবিতে প্রায় ${loss} হেক্টর পানি মাটি হয়েছে, প্রায়ই নতুন বালু বা চর। প্রায় ${gain} হেক্টর মাটি পানি হয়েছে, নদীর পাড়ে বা চরে।`,
                )}
          </p>
          <ChangeFigures metrics={check.metrics} withLocalUnits={canal} className="mt-4" />
          {comparedPercent !== null && <ComparedBar percent={comparedPercent} radar={byRadar} className="mt-4" />}
          <button type="button" onClick={() => goTo('compare')} className="btn btn-primary mt-4 w-full">
            {say('Compare the two images', 'দুই ছবি তুলনা করুন')}
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      ) : failed ? (
        <Problem message={say('The areas of this check could not be read.', 'এই পর্যবেক্ষণের আয়তন পড়া যায়নি।')} onRetry={reloadChecks} />
      ) : checksState === 'error' ? (
        <Problem message={checksMessage} onRetry={reloadChecks} />
      ) : checksState === 'ready' || checksState === 'missing' ? (
        <Nothing title={say('No satellite check of this place yet', 'এই এলাকার এখনো কোনো স্যাটেলাইট পর্যবেক্ষণ নেই')}>
          <p>{say('Choose two dates and HydroLens compares the pictures. Or press “Check any spot” and then a river or canal.', 'দুটি তারিখ বাছুন, HydroLens ছবি দুটি তুলনা করবে। অথবা “যেকোনো জায়গা দেখুন” চেপে একটি নদী বা খালে চাপ দিন।')}</p>
          <button type="button" onClick={() => goTo('review')} className="btn btn-primary mt-3">
            {say('Make a check', 'পর্যবেক্ষণ করুন')}
          </button>
        </Nothing>
      ) : (
        <Waiting>{say('Loading the latest satellite check…', 'সর্বশেষ স্যাটেলাইট পর্যবেক্ষণ আনা হচ্ছে…')}</Waiting>
      )}

      {check && (
        <section className={section}>
          <div className="mb-1.5 flex items-baseline justify-between gap-3">
            <h3 className={heading}>{say('Where to look first', 'আগে কোথায় দেখবেন')}</h3>
            <button type="button" onClick={() => setAllSpots(true)} className="btn-text !min-h-[28px] text-xs max-[720px]:!min-h-[40px] font-semibold">
              {say('All marked spots', 'সব চিহ্নিত জায়গা')}
            </button>
          </div>
          <MarkedSpots compact onShow={onShowSpot} />
        </section>
      )}
      {check && (
        <section className={section}>
          <h3 className={heading}>{say('Who and what is nearby', 'আশেপাশে কারা ও কী আছে')}</h3>
          <Nearby className="mt-2.5" />
        </section>
      )}
      {check && (
        <section className={section}>
          <h3 className={heading}>{say('A second look with AI', 'এআই দিয়ে আরেকবার দেখা')}</h3>
          <AiSecondLook className="mt-1.5" />
        </section>
      )}

      {check && (
        <section className={section}>
          <h3 className={heading}>{say('Take it with you', 'সঙ্গে নিন')}</h3>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <SaveFile key={check.id} url={api.fileUrl.analysisReport(check.id)} fileName={`hydrolens-${check.region_id}-${dhakaIsoDate(check.after?.datetime, check.id)}-report.pdf`} name={say('PDF report', 'পিডিএফ রিপোর্ট')} />
            <button type="button" disabled={!analysisGeoJson} onClick={exportGeoJson} className="btn btn-quiet !min-h-[42px] flex-1 whitespace-nowrap !px-4 text-[13px]">
              <Download className="h-4 w-4" aria-hidden="true" />
              {say('Map file (GeoJSON)', 'মানচিত্র ফাইল (GeoJSON)')}
            </button>
          </div>
        </section>
      )}

      <BanglaMessage className={section} />
      <div className={section}>
        <p className="text-xs leading-relaxed text-mist">{say('Satellite screening, not an official warning. Someone should visit the place to be sure.', 'স্যাটেলাইট পর্যবেক্ষণ, সরকারি সতর্কতা নয়। নিশ্চিত হতে কাউকে জায়গাটি দেখতে হবে।')}</p>
        {check && (
          <SourceLine
            className="mt-2"
            source={/sentinel-1/.test(String(check.after?.collection || '')) ? 'Sentinel-1' : 'Sentinel-2'}
            dates={before && after ? `${before} → ${after}` : undefined}
            unit={say('areas in hectares', 'আয়তন হেক্টরে')}
          />
        )}
        <p className="tabular mt-1 text-xs text-haze">
          {activeRegion.center[0].toFixed(4)}°N, {activeRegion.center[1].toFixed(4)}°E ({say('centre', 'কেন্দ্র')})
        </p>
      </div>

      {allSpots && (
        <Sheet
          title={say('Marked spots', 'চিহ্নিত জায়গা')}
          intro={say('Places in this check where water or land changed. Start with the largest and look at them on the ground.', 'এই পর্যবেক্ষণে যেখানে পানি বা মাটি বদলেছে। বড়গুলো থেকে শুরু করে মাঠে গিয়ে দেখুন।')}
          size="wide"
          onClose={() => setAllSpots(false)}
        >
          <MarkedSpots
            onShow={(...spot) => {
              setAllSpots(false);
              onShowSpot(...spot);
            }}
          />
        </Sheet>
      )}
    </div>
  );
}

const ADVICE = 'এখানে যাচাইকৃত পূর্বাভাস বা ফসলের পরামর্শ নেই। যেকোনো নদীভাঙন বা খাল ভরাটের পরিবর্তন মাঠ পর্যায়ে যাচাই করুন।';

/** A message to read out to people at the place, always in Bangla. */
function BanglaMessage({ className }: { className: string }) {
  const [silent, setSilent] = useState(false);
  const speak = () => {
    if (!('speechSynthesis' in window)) {
      setSilent(true);
      return;
    }
    window.speechSynthesis.cancel();
    const words = new SpeechSynthesisUtterance(ADVICE);
    words.lang = 'bn-BD';
    words.rate = 0.92;
    window.speechSynthesis.speak(words);
  };
  return (
    <section className={className}>
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-bold text-foam">{say('Message in Bangla', 'বাংলায় বার্তা')}</h3>
        <button type="button" onClick={speak} className="btn btn-sm btn-quiet">
          <Volume2 className="h-4 w-4" aria-hidden="true" />
          {say('Listen', 'শুনুন')}
        </button>
      </div>
      <p lang="bn" className="mt-1.5 text-[14px] text-mist">
        {ADVICE}
      </p>
      {silent && <p className="mt-1.5 text-xs text-haze">{say('This browser cannot read aloud.', 'এই ব্রাউজার পড়ে শোনাতে পারে না।')}</p>}
    </section>
  );
}
