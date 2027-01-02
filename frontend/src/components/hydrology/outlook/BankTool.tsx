import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { PenLine, X } from 'lucide-react';
import { api, rawReason } from '../../../api/client';
import { say } from '../../../i18n/localise';
import { useWorkspace } from '../../../state/Workspace';
import { ChartTable } from '../../common/ChartTable';
import { SourceLine } from '../../ui/Data';
import { Nothing, Problem, Waiting } from '../../ui/Notes';
import { useBringBack } from '../useBringBack';
import { horizonsForMap, lineLength, monthRows, readForecast, yearRows, type BankRow } from './bankLine';
import { BankPicture, LAND, WATER, rowWords } from './BankPicture';
import { BankResult } from './BankResult';
import { BankTrust } from './BankTrust';
import { HowToDraw } from './HowToDraw';
import { metres, periodName } from './words';

/** The last answer outlives the page: it is still there after a look at the map. */
let kept: { key: string; result: any } | null = null;

/** The server answers in English sentences; these are the ones a user can do something about. */
const REFUSED = /no longer than|at least 60 m|inside the selected|enabled for/;
function explain(error: unknown): string {
  const message = rawReason(error);
  if (/no longer than/.test(message)) return say('The line is too long: keep it under 5 km. Draw it across one riverbank, from water to land.', 'রেখাটি অনেক লম্বা: ৫ কিমির কম রাখুন। একটি তীরের আড়াআড়ি, পানি থেকে মাটির দিকে আঁকুন।');
  if (/at least 60 m/.test(message)) return say('The line is too short: make it at least 60 m, from the water across the bank onto land.', 'রেখাটি খুব ছোট: পানি থেকে তীর পেরিয়ে মাটি পর্যন্ত অন্তত ৬০ মিটার করুন।');
  if (/inside the selected/.test(message)) return say('The line runs out of the watched area. Keep both ends inside the frame on the map.', 'রেখাটি পর্যবেক্ষণের এলাকার বাইরে চলে গেছে। দুই মাথাই মানচিত্রের চারকোনা সীমার ভেতরে রাখুন।');
  if (/enabled for/.test(message)) return say('This tool works only for the river places that HydroLens has bank maps for.', 'এই হিসাব শুধু সেসব নদী এলাকায় চলে, যেগুলোর তীরের মানচিত্র HydroLens-এ আছে।');
  return (error instanceof Error && error.message) || say('The bank could not be worked out.', 'তীরের হিসাব করা যায়নি।');
}

/** Draw a line across one bank; see where the bank has been along it, and how far it may move. */
export function BankTool() {
  const { activeRegion, drawings, startDrawing, setTransect } = useWorkspace();
  const { coords } = drawings.transect;
  const key = activeRegion && coords.length === 2 ? `${activeRegion.id} ${coords.flat().map((n) => n.toFixed(6)).join(' ')}` : null;
  const [answer, setAnswer] = useState<{ key: string; result: any } | null>(kept);
  const [error, setError] = useState<{ text: string; refused: boolean } | null>(null);
  const [tries, setTries] = useState(0);
  const top = useRef<HTMLDivElement>(null);
  const result = answer?.key === key ? answer?.result : null;

  // back from the map with a new line: bring this tool into view again
  useBringBack(top, !!key && kept?.key !== key);

  useEffect(() => {
    if (!key || !activeRegion || kept?.key === key) return;
    let dropped = false;
    setError(null);
    api.runBankShiftForecast(activeRegion.id, [coords[0], coords[1]], `${activeRegion.label_en || activeRegion.label} transect`.slice(0, 80)).then(
      (found) => {
        if (dropped) return;
        kept = { key, result: found };
        setAnswer(kept);
        setTransect(coords, horizonsForMap(readForecast(found, new Date())));
      },
      (e) => !dropped && setError({ text: explain(e), refused: REFUSED.test(rawReason(e)) }),
    );
    return () => {
      dropped = true;
    };
    // `coords` and `activeRegion` are part of `key`; the map marks set above must not start this again
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, tries]);

  const clear = () => {
    kept = null;
    setAnswer(null);
    setError(null);
    setTransect([]);
  };

  if (activeRegion?.has_bank_history === false)
    return (
      <div>
        <h3 className="max-w-2xl text-[22px] font-extrabold leading-snug tracking-[-0.01em] text-foam">{say('How far may this bank move?', 'এই তীর কতদূর সরতে পারে?')}</h3>
        <Nothing className="mt-5 max-w-2xl" title={say('Riverbank prediction is not available here', 'এখানে নদীতীরের পূর্বাভাস নেই')}>
          {say('It needs about 40 years of riverbank lines, which are only prepared for the built-in river places.', 'এর জন্য প্রায় ৪০ বছরের তীররেখা লাগে, যা শুধু আগে থেকে রাখা নদীর জায়গাগুলোর জন্য তৈরি আছে।')}
        </Nothing>
      </div>
    );

  return (
    <div ref={top} className="scroll-mt-24">
      <h3 className="max-w-2xl text-[22px] font-extrabold leading-snug tracking-[-0.01em] text-foam">{say('How far may this bank move?', 'এই তীর কতদূর সরতে পারে?')}</h3>
      <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-mist">
        {say(
          'Draw a line across one riverbank on the map. HydroLens then looks along it through 40 years of satellite maps and works out where the bank may stand in 3 months, 1 year and 3 years.',
          'মানচিত্রে একটি নদীতীরের আড়াআড়ি রেখা আঁকুন। HydroLens তখন ৪০ বছরের স্যাটেলাইট মানচিত্রে সেই রেখা বরাবর দেখে, আর হিসাব করে ৩ মাস, ১ বছর ও ৩ বছর পরে তীর কোথায় থাকতে পারে।',
        )}
      </p>
      <div className="mt-5 flex flex-wrap items-center gap-2.5">
        <button type="button" onClick={() => startDrawing('bank-transect')} className={`btn ${key ? 'btn-quiet' : 'btn-primary'}`}>
          <PenLine aria-hidden="true" className="h-4 w-4" />
          {key ? say('Draw another line', 'আরেকটি রেখা আঁকুন') : say('Draw a line on the map', 'মানচিত্রে রেখা আঁকুন')}
        </button>
        {coords.length > 0 && (
          <button type="button" onClick={clear} className="btn btn-text">
            <X aria-hidden="true" className="h-4 w-4" />
            {say('Clear', 'মুছুন')}
          </button>
        )}
        {key && (
          <span className="tabular text-xs leading-relaxed text-haze">
            {say('Your line', 'আপনার রেখা')}: {metres(lineLength(coords))}, {coords.map((c) => `${c[1].toFixed(4)}°N ${c[0].toFixed(4)}°E`).join(' → ')}
          </span>
        )}
      </div>

      <div className="mt-8" aria-live="polite">
        {error ? (
          // the same line would be refused again: another one has to be drawn
          <Problem message={error.text} onRetry={error.refused ? undefined : () => setTries((n) => n + 1)} />
        ) : key && !result ? (
          <Waiting>{say('Looking along your line through 40 years of maps…', '৪০ বছরের মানচিত্রে আপনার রেখা বরাবর দেখা হচ্ছে…')}</Waiting>
        ) : result ? (
          <Answer result={result} />
        ) : (
          <Steps />
        )}
      </div>
    </div>
  );
}

function Steps() {
  return (
    <div className="grid items-center gap-x-12 gap-y-7 md:grid-cols-[minmax(0,6fr)_minmax(0,5fr)]">
      <HowToDraw />
      <ol className="space-y-5 text-[15px] leading-relaxed text-mist">
        <li>
          <strong className="block text-foam">{say('1. Press in the river', '১. নদীর পানিতে চাপ দিন')}</strong>
          {say('Start in open water, close to the bank you care about.', 'যে তীর নিয়ে ভাবছেন, তার কাছে খোলা পানিতে শুরু করুন।')}
        </li>
        <li>
          <strong className="block text-foam">{say('2. Press on the land behind the bank', '২. তীরের পেছনে মাটিতে চাপ দিন')}</strong>
          {say('Cross only one bank. 300 m to 2 km works well; 5 km is the most.', 'শুধু একটি তীর পার হন। ৩০০ মিটার থেকে ২ কিমি ভালো; সর্বোচ্চ ৫ কিমি।')}
        </li>
        <li>
          <strong className="block text-foam">{say('3. Read the answer here', '৩. উত্তর এখানে দেখুন')}</strong>
          {say('The result appears by itself when you come back. With a keyboard: move the map with the arrow keys and press Enter for each end.', 'ফিরে এলে ফল নিজে থেকেই আসবে। কিবোর্ডে: তীর চিহ্নে মানচিত্র সরিয়ে প্রতিটি মাথায় Enter চাপুন।')}
        </li>
      </ol>
    </div>
  );
}

function Answer({ result }: { result: any }) {
  const { lang } = useWorkspace();
  const years = yearRows(result);
  const months = monthRows(result);
  const forecast = readForecast(result, new Date());
  // newer pictures than the yearly and monthly maps: the last Sentinel bank and this year's radar bank
  const latest: BankRow[] = [];
  if (forecast && !years.some((r) => r.period === forecast.lastPeriod) && !months.some((r) => r.period === forecast.lastPeriod)) latest.push({ period: forecast.lastPeriod, kind: 'bank', at: forecast.lastAt });
  const radar = result.radar_november_update;
  if (radar?.status === 'available' && Number.isFinite(Number(radar.position_m))) latest.push({ period: `${radar.year ?? new Date().getFullYear()}-11`, kind: 'bank', at: Number(radar.position_m) });
  const length = forecast?.length || Number(result.measured?.transect_length_m) || 0;
  const kinds = new Set([...years, ...months, ...latest].map((r) => r.kind));

  return (
    <div className="grid gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:grid-rows-[auto_1fr]">
      {length > 0 && years.length + months.length + latest.length > 0 && (
        <figure className="min-w-0">
          <figcaption className="text-sm font-semibold text-mist">{say('Your line, one row for each satellite map', 'আপনার রেখা, প্রতিটি স্যাটেলাইট মানচিত্রের জন্য এক সারি')}</figcaption>
          <div className="mt-4">
            <BankPicture years={years} months={months} latest={latest} forecast={forecast} length={length} />
          </div>
          <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-xs text-mist">
            <Key style={{ background: WATER }}>{say('Water', 'পানি')}</Key>
            <Key style={{ background: LAND }}>{say('Land', 'মাটি')}</Key>
            {kinds.has('water') && <Key style={{ background: WATER, opacity: 0.5 }}>{say('Water on the whole line', 'পুরো রেখায় পানি')}</Key>}
            {kinds.has('land') && <Key style={{ background: LAND, opacity: 0.4 }}>{say('Land where the line starts', 'রেখার শুরুতেই মাটি')}</Key>}
            {kinds.has('many') && <Key style={{ background: `repeating-linear-gradient(90deg, ${WATER}8c 0 5px, ${LAND}66 5px 10px)` }}>{say('More than one bank', 'একাধিক তীর')}</Key>}
            {kinds.has('unseen') && <Key style={{ borderTop: '2px dotted #8fa5a3', height: 2 }}>{say('No clear picture', 'পরিষ্কার ছবি নেই')}</Key>}
            {forecast && <Key style={{ background: 'rgba(255,197,99,0.35)', border: '1px dashed #ffc563' }}>{say('Range: 9 in 10 chance', 'সীমা: ১০ বারে ৯ বার')}</Key>}
          </ul>
        </figure>
      )}
      <div className="min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1">
        <BankResult result={result} forecast={forecast} years={years} months={months} />
        <div className="mt-7 space-y-3">
          <SourceLine
            source={say('JRC Global Surface Water and Sentinel satellites', 'JRC Global Surface Water ও Sentinel স্যাটেলাইট')}
            href="https://global-surface-water.appspot.com/"
            dates={result.measured ? say(`Maps from ${result.measured.source_period}`, `${result.measured.source_period}-এর মানচিত্র`) : undefined}
            unit={say('30 m squares', '৩০ মিটার ঘর')}
            limits={say(
              'A statistical estimate for deciding where to look, not a warning and not an official forecast of the Water Development Board. The edge of the water in a satellite picture is not a surveyed bank: it also moves when the river rises or falls. For decisions about moving a home, ask the Water Development Board and look at the bank itself.',
              'কোথায় দেখতে যাবেন তা ঠিক করতে একটি পরিসংখ্যানের অনুমান; এটি সতর্কবার্তা বা পানি উন্নয়ন বোর্ডের সরকারি পূর্বাভাস নয়। স্যাটেলাইট ছবিতে পানির কিনারা মাপা তীর নয়: নদীর পানি বাড়লে-কমলেও তা সরে। ঘর সরানোর মতো সিদ্ধান্তে পানি উন্নয়ন বোর্ডকে জিজ্ঞেস করুন এবং তীর নিজে দেখুন।',
            )}
          />
          <ChartTable
            lang={lang}
            caption={say('What each satellite map shows on the line', 'প্রতিটি মানচিত্রে রেখা বরাবর কী দেখা যায়')}
            columns={[
              { key: 'when', label: say('Map', 'মানচিত্র') },
              { key: 'what', label: say('What it shows', 'কী দেখা যায়') },
            ]}
            rows={[...years, ...months, ...latest].map((r) => ({ when: periodName(r.period), what: rowWords(r) }))}
          />
        </div>
      </div>
      {/* after the answer on a phone, under the picture on a wide screen */}
      {forecast && (
        <div className="min-w-0 lg:col-start-1">
          <BankTrust result={result} forecast={forecast} />
        </div>
      )}
    </div>
  );
}

function Key({ style, children }: { style: CSSProperties; children: ReactNode }) {
  return (
    <li className="flex items-center gap-2">
      <span aria-hidden="true" className="h-3 w-5 rounded-[2px]" style={style} />
      {children}
    </li>
  );
}
