import { say } from '../../../i18n/localise';
import { useWorkspace } from '../../../state/Workspace';
import { Nothing } from '../../ui/Notes';
import { roundPeople } from '../peopleRange.ts';

const PRIORITY = (tier: string): string =>
  ({ critical: say('very high', 'অতি উচ্চ'), high: say('high', 'উচ্চ'), moderate: say('moderate', 'মাঝারি'), low: say('low', 'কম') })[tier] || '';

/** What a named place is, as OpenStreetMap says it. Only health care and schools are listed by name. */
const FACILITY = ({ category, subtype }: { category: string; subtype?: string }): string => {
  const exact: Record<string, string> = {
    hospital: say('hospital', 'হাসপাতাল'),
    clinic: say('clinic', 'ক্লিনিক'),
    doctors: say('doctor', 'ডাক্তারখানা'),
    centre: say('health centre', 'স্বাস্থ্যকেন্দ্র'),
    school: say('school', 'স্কুল'),
    kindergarten: say('kindergarten', 'কিন্ডারগার্টেন'),
    college: say('college', 'কলেজ'),
    university: say('university', 'বিশ্ববিদ্যালয়'),
  };
  return exact[subtype ?? ''] || (category === 'health' ? say('clinic or hospital', 'ক্লিনিক বা হাসপাতাল') : say('school', 'স্কুল'));
};

/** An average home has about five people; with far more people than that, most homes are missing from the map. */
const PEOPLE_PER_BUILDING_ODD = 20;

/** Buildings, people, schools and roads from OpenStreetMap close to the changes (`counts`, one answer of the server). */
export function NearbyCounts({ counts, scope }: { counts: any; scope: string }) {
  const { lang } = useWorkspace();
  const people = Number(counts.estimated_residents || 0);
  const buildings = Number(counts.buildings || 0);
  const fromCensusMap = counts.residents_source === 'worldpop_2026';
  const n = (value: unknown) => Number(value || 0).toLocaleString('en-US');
  const rows: Array<[string, string]> = [
    [say('Buildings on the map', 'মানচিত্রে আঁকা ভবন'), n(buildings)],
    [say('Schools', 'স্কুল'), n(counts.schools)],
    [say('Clinics and hospitals', 'ক্লিনিক ও হাসপাতাল'), n(counts.hospitals_clinics)],
    [say('Roads', 'রাস্তা'), say(`${n(counts.road_km)} km`, `${n(counts.road_km)} কিমি`)],
    [
      say('Embankments', 'বাঁধ'),
      Number(counts.embankment_km) > 0
        ? say(`${n(counts.embankments)}, together ${n(counts.embankment_km)} km`, `${n(counts.embankments)}টি, মোট ${n(counts.embankment_km)} কিমি`)
        : n(counts.embankments),
    ],
  ];
  const named: any[] = Array.isArray(counts.named_facilities) ? counts.named_facilities.filter((f: any) => f.category === 'health' || f.category === 'school').slice(0, 4) : [];
  const priority = PRIORITY(counts.risk_tier);
  return (
    <div>
      <p className="text-[15px] font-bold leading-snug text-foam">
        {say(
          `${counts.truncated && !fromCensusMap ? 'At least' : 'About'} ${n(roundPeople(people))} people`,
          `${counts.truncated && !fromCensusMap ? 'অন্তত' : 'প্রায়'} ${n(roundPeople(people))} জন মানুষ`,
        )}
      </p>
      <dl className="mt-1.5">
        {rows.map(([label, value]) => (
          <div key={label} className="flex items-baseline justify-between gap-3 border-b border-hair py-1.5">
            <dt className="text-xs text-mist">{label}</dt>
            <dd className="tabular text-right text-sm font-bold text-foam">{value}</dd>
          </div>
        ))}
      </dl>
      {named.length > 0 && (
        <ul aria-label={say('Closest schools and clinics', 'কাছের স্কুল ও ক্লিনিক')} className="mt-2.5 space-y-1 text-xs">
          {named.map((f, i) => (
            <li key={`${f.name}-${i}`} className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 truncate font-semibold text-foam">
                {lang === 'bn' ? f.name_bn || f.name : f.name} <span className="font-normal text-haze">{FACILITY(f)}</span>
              </span>
              <span className="tabular shrink-0 text-mist">{say(`${f.distance_m} m`, `${f.distance_m} মিটার`)}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2.5 text-xs leading-relaxed text-haze">
        {scope} {priority && say(`Where to check first: ${priority} priority.`, `যাচাইয়ের অগ্রাধিকার: ${priority}।`)}{' '}
        {say('All this is near the change, not confirmed damaged.', 'এগুলো পরিবর্তনের কাছে আছে, ক্ষতি নিশ্চিত নয়।')}{' '}
        {fromCensusMap
          ? say('People: 2026 population map (WorldPop), an estimate. The rest: OpenStreetMap.', 'মানুষ: ২০২৬ সালের জনসংখ্যা মানচিত্র (WorldPop), আনুমানিক। বাকি সব: ওপেনস্ট্রিটম্যাপ।')
          : say('The number of people is an estimate from the buildings. Source: OpenStreetMap.', 'মানুষের সংখ্যা ভবন থেকে করা অনুমান। উৎস: ওপেনস্ট্রিটম্যাপ।')}
      </p>
      {buildings * PEOPLE_PER_BUILDING_ODD < Math.max(1, people) && (
        <p className="mt-2 text-xs leading-relaxed text-place-text">
          {say('Few or no buildings are drawn on OpenStreetMap here. In reality there are more, and there may be more schools and clinics too.', 'ওপেনস্ট্রিটম্যাপে এখানে খুব কম ভবন আঁকা আছে বা নেই। বাস্তবে আরও আছে, স্কুল ও ক্লিনিকও বেশি থাকতে পারে।')}
        </p>
      )}
    </div>
  );
}

/** Who and what is near the changes of the open check. */
export function Nearby({ className = '' }: { className?: string }) {
  const { analysisExposure } = useWorkspace();
  const near = analysisExposure?.hotspot_corridor;
  const whole = analysisExposure?.aoi_total;
  const counts = near?.available ? near : whole?.available ? whole : null;
  if (counts) {
    const all = counts === whole || near?.fallback_to_aoi;
    return (
      <div className={className}>
        <NearbyCounts counts={counts} scope={all ? say('In the whole watched area.', 'পুরো নজরদারি এলাকায়।') : say('Within 150 m of the marked spots.', 'চিহ্নিত জায়গার ১৫০ মিটারের মধ্যে।')} />
      </div>
    );
  }
  if (analysisExposure)
    return (
      <Nothing className={className} title={say('Not on this server', 'এই সার্ভারে নেই')}>
        {say('The list of homes, schools and roads is not installed here. That does not mean nobody lives nearby.', 'বাড়ি, স্কুল ও রাস্তার তালিকা এখানে বসানো নেই। এর মানে এই নয় যে কাছে কেউ থাকে না।')}
      </Nothing>
    );
  return <p className={`text-xs text-haze ${className}`}>{say('Homes, schools and roads near the changes are not known yet.', 'বদলের কাছের বাড়ি, স্কুল ও রাস্তার তথ্য এখনো জানা যায়নি।')}</p>;
}
