import { ChevronLeft, ChevronRight, CloudSun } from 'lucide-react';
import { say } from '../../i18n/localise';
import { useWorkspace } from '../../state/Workspace';
import { longDate, pictureDate } from '../../utils/format';
import { LegendMark } from '../map/workspace/LegendMark';
import { LOSS_AND_GAIN } from '../map/workspace/spotLook';
import { axisOf, monsoons, monthName, monthTicks, placeOn } from '../map/workspace/timelineAxis.ts';
import { areaDigits, useShownCheck } from '../map/workspace/useShownCheck';
import { inMonsoon } from './dividerPlace.ts';
import { isRadar } from './scenePhotos';
import { radarFilled } from './words';

/** Below this share the numbers describe only a part of the place. */
const ENOUGH_COMPARED = 90;

/** Plain warnings about what can make the two pictures differ without anything having changed. */
export function useCautions(short = false): string | null {
  const { check, comparedPercent } = useShownCheck();
  if (!check) return null;
  const wet = [inMonsoon(check.before?.datetime), inMonsoon(check.after?.datetime)];
  const seasons = wet[0] !== null && wet[1] !== null && wet[0] !== wet[1];
  const parts = [
    comparedPercent !== null && comparedPercent < ENOUGH_COMPARED
      ? radarFilled(check)
        ? say(
            `Only ${comparedPercent}% of the area was clear of cloud on both dates. In the rest only the radar could compare.`,
            `দুই তারিখেই মেঘমুক্ত ছিল এলাকার মাত্র ${comparedPercent}%। বাকি অংশে শুধু রাডার তুলনা করতে পেরেছে।`,
          )
        : isRadar(check.before)
          ? say(`Only ${comparedPercent}% of the area is in both radar pictures.`, `দুটি রাডার ছবিতেই আছে এলাকার মাত্র ${comparedPercent}%।`)
        : say(
            `Only ${comparedPercent}% of the area could be compared, the rest was under cloud or has no picture.`,
            `এলাকার মাত্র ${comparedPercent}% তুলনা করা গেছে, বাকি অংশে মেঘ ছিল বা ছবি নেই।`,
          )
      : null,
    seasons
      ? wet[0]
        ? say('The earlier picture is from the monsoon, the later one from the dry months: lower water alone can look like new land.', 'আগের ছবি বর্ষার, পরেরটি শুকনা মৌসুমের: শুধু পানি কমলেও নতুন মাটির মতো দেখায়।')
        : say('The later picture is from the monsoon: high water alone can look like lost land.', 'পরের ছবি বর্ষার: শুধু পানি বাড়লেও মাটি হারানোর মতো দেখায়।')
      : null,
  ].filter(Boolean);
  if (short && parts.length) {
    const little = comparedPercent !== null && comparedPercent < ENOUGH_COMPARED && (isRadar(check.before) ? say(`Only ${comparedPercent}% is in both pictures.`, `দুই ছবিতেই আছে মাত্র ${comparedPercent}%।`) : say(`Only ${comparedPercent}% clear on both dates.`, `দুই তারিখেই পরিষ্কার মাত্র ${comparedPercent}%।`));
    return [little, seasons && say('Monsoon against dry months.', 'বর্ষার সঙ্গে শুকনা মৌসুমের তুলনা।')].filter(Boolean).join(' ');
  }
  return parts.length ? parts.join(' ') : null;
}

/** The two areas of change, with the marks they have on the picture. */
export function ChangeNumbers({ small = false }: { small?: boolean }) {
  const { lossHa, gainHa, waiting } = useShownCheck();
  return (
    <dl className={`flex shrink-0 gap-5 transition-opacity duration-300 ${waiting ? 'opacity-40' : ''}`}>
      {([['loss', lossHa], ['gain', gainHa]] as const).map(([kind, ha]) => (
        <div key={kind} className="flex flex-col">
          <dd className={`tabular order-1 flex items-center gap-2 whitespace-nowrap font-extrabold leading-6 tracking-[-0.01em] text-foam ${small ? 'text-[15px]' : 'text-[17px]'}`}>
            <LegendMark {...LOSS_AND_GAIN[kind]} />
            {areaDigits(ha)} <span className="-ml-1 text-2xs font-semibold tracking-normal text-mist">{say('ha', 'হেক্টর')}</span>
          </dd>
          <dt className="order-2 text-2xs leading-[1.35] text-mist">{kind === 'loss' ? say('possibly water to land', 'সম্ভাব্য পানি থেকে মাটি') : say('possibly land to water', 'সম্ভাব্য মাটি থেকে পানি')}</dt>
        </div>
      ))}
    </dl>
  );
}

/** Which check of this place is shown, when there are several. */
export function CheckChooser({ small = false }: { small?: boolean }) {
  const { analyses, selectedAnalysisId, selectAnalysis } = useWorkspace();
  if (analyses.length < 2) return null;
  const at = analyses.findIndex((a) => a.id === selectedAnalysisId);
  const step = (by: number, name: string, Icon: typeof ChevronLeft) => (
    <button type="button" onClick={() => selectAnalysis(analyses[at + by].id)} disabled={!analyses[at + by]} aria-label={name} title={name} className="btn-icon !h-9 !w-9 bg-white/10 disabled:opacity-30 max-[720px]:!h-10 max-[720px]:!w-10">
      <Icon className="h-4 w-4" aria-hidden="true" />
    </button>
  );
  return (
    <div role="group" aria-label={say('Satellite check', 'স্যাটেলাইট পর্যবেক্ষণ')} className={`flex shrink-0 items-center ${small ? '' : 'gap-1'}`}>
      {step(-1, say('Earlier check', 'আগের পর্যবেক্ষণ'), ChevronLeft)}
      <span aria-live="polite" className={`tabular text-center text-2xs font-semibold leading-[1.3] text-foam ${small ? 'min-w-[26px]' : 'min-w-[58px]'}`}>
        <span className={small ? 'sr-only' : 'block'}>{say('Check', 'পর্যবেক্ষণ')} </span>
        {small ? `${at + 1}/${analyses.length}` : say(`${at + 1} of ${analyses.length}`, `${at + 1} / ${analyses.length}`)}
      </span>
      {step(1, say('Later check', 'পরের পর্যবেক্ষণ'), ChevronRight)}
    </div>
  );
}

/** When the two pictures were taken, on a line of months with the monsoon marked. */
function DateLine() {
  const { analyses, lang } = useWorkspace();
  const { check } = useShownCheck();
  const from = check?.before?.datetime;
  const to = check?.after?.datetime;
  const axis = axisOf([from, to, ...analyses.map(pictureDate)]);
  if (!axis || !from || !to) return <div className="h-[46px] min-w-0 flex-1" />;
  const a = placeOn(axis, from)!;
  const b = placeOn(axis, to)!;
  return (
    <div
      role="img"
      aria-label={say(`The pictures are from ${longDate(from)} and ${longDate(to)}.`, `ছবি দুটি ${longDate(from)} ও ${longDate(to)} তারিখের।`)}
      className="relative mx-2.5 h-[46px] min-w-[190px] flex-1"
    >
      {monsoons(axis).map((wet) => {
        const left = placeOn(axis, wet.from)!;
        const width = placeOn(axis, wet.to)! - left;
        return (
          <div key={wet.from} className="absolute top-[3px] h-[25px] overflow-hidden rounded-[5px] bg-gain/[0.13]" style={{ left: `${left}%`, width: `${width}%` }}>
            {width > 20 && <span className="block truncate px-1.5 text-[10.5px] font-semibold leading-[13px] text-foam/70">{say('Monsoon', 'বর্ষা')}</span>}
          </div>
        );
      })}
      <div className="absolute inset-x-0 top-[20px] h-1 rounded-full bg-white/20" />
      <div className="absolute top-[20px] h-1 bg-foam/70 transition-[left,width] duration-500 ease-river" style={{ left: `${a}%`, width: `${b - a}%` }} />
      {[a, b].map((at, i) => (
        <span
          key={i}
          title={longDate(i ? to : from)}
          className={`absolute top-[15px] h-3.5 w-3.5 -translate-x-1/2 rounded-full border-[3px] border-white transition-[left] duration-500 ease-river ${i ? 'bg-white' : 'bg-deep'}`}
          style={{ left: `${at}%` }}
        />
      ))}
      <div aria-hidden="true" className="absolute inset-x-0 top-[31px] text-[11px] font-semibold leading-[15px] text-foam/65">
        {monthTicks(axis, 230).map(({ at, withYear }) => (
          <span key={at} className="absolute whitespace-nowrap" style={{ left: `${placeOn(axis, at)}%` }}>
            {monthName(at, lang, withYear)}
          </span>
        ))}
      </div>
    </div>
  );
}

export function Cautions({ short = false, className = '' }: { short?: boolean; className?: string }) {
  const text = useCautions(short);
  const { check, comparedPercent } = useShownCheck();
  if (!text)
    return comparedPercent === null ? null : (
      <p className={`text-2xs leading-[1.45] text-mist ${className}`}>
        {isRadar(check?.before) ? say(`Both radar pictures show ${comparedPercent}% of the area.`, `দুটি রাডার ছবিতেই এলাকার ${comparedPercent}% আছে।`) : say(`Both pictures were clear over ${comparedPercent}% of the area.`, `দুই ছবিতেই এলাকার ${comparedPercent}% পরিষ্কার ছিল।`)}
      </p>
    );
  return (
    <p className={`flex gap-2 text-2xs font-semibold leading-[1.45] text-place-text ${className}`}>
      <CloudSun className="mt-px h-4 w-4 shrink-0" aria-hidden="true" />
      <span>{text}</span>
    </p>
  );
}

/** The slim band at the foot of the screen: which check, when, how much changed, and what to be careful about. */
export function CheckStrip() {
  return (
    <div className="glass w-full rounded-[16px] px-4 py-2">
      <div className="flex items-center gap-4">
        <CheckChooser />
        <DateLine />
        <ChangeNumbers />
      </div>
      <Cautions className="mt-1.5 border-t border-hair pt-1.5" />
    </div>
  );
}
