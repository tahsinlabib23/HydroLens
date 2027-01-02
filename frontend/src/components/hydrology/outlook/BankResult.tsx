import { ArrowRight } from 'lucide-react';
import { say } from '../../../i18n/localise';
import { lengthLike } from '../../../utils/everyday';
import { ListenButton } from '../../common/ListenButton';
import { roundPeople } from '../../map/peopleRange.ts';
import { useWorkspace } from '../../../state/Workspace';
import { dateRange } from '../../../utils/format';
import { More } from '../More';
import { BankContext } from './BankContext';
import { lineLength, type BankForecast, type BankHorizon, type BankRow } from './bankLine';
import { NoForecast } from './NoForecast';
import { count, dueName, levelName, metres, periodName } from './words';

/** The result in words: what may happen, how sure that is, and why there is sometimes no forecast. */
export function BankResult({ result, forecast, years, months }: { result: any; forecast: BankForecast | null; years: BankRow[]; months: BankRow[] }) {
  const { showOnMap, drawings } = useWorkspace();
  const seeOnMap = () => {
    const [a, b] = drawings.transect.coords;
    // so close that the line is about 400 points long
    const zoom = Math.log2((156543 * Math.cos((a[1] * Math.PI) / 180) * 400) / Math.max(50, lineLength(drawings.transect.coords)));
    showOnMap((a[1] + b[1]) / 2, (a[0] + b[0]) / 2, Math.max(10, Math.min(16, zoom)));
  };
  if (!forecast) return <NoForecast result={result} rows={[...years, ...months]} />;
  const after = [...years, ...months].filter((r) => r.period.slice(0, 4) > forecast.lastPeriod.slice(0, 4) && r.kind !== 'unseen');
  const drowned = after.length > 0 && after.filter((r) => r.kind === 'water').length > after.length / 2;
  // what is over by now is no outlook any more
  const ahead = forecast.horizons.filter((h) => !h.passed);
  const year = ahead.find((h) => h.years >= 1) ?? ahead[0];

  return (
    <div>
      {forecast.old || !year ? (
        <>
          <p className="text-xl font-extrabold leading-snug tracking-[-0.01em] text-foam">{say(`The last clear bank on this line is from ${periodName(forecast.lastPeriod)}`, `এই রেখায় শেষ স্পষ্ট তীর দেখা গেছে ${periodName(forecast.lastPeriod)} সালে`)}</p>
          <p className="mt-2.5 text-[15px] leading-relaxed text-mist">
            {drowned
              ? say('Since then most maps show water along the whole line: the bank has probably moved beyond its end. ', 'এর পরের বেশির ভাগ মানচিত্রে পুরো রেখা জুড়ে পানি: তীর সম্ভবত রেখার মাথা ছাড়িয়ে সরে গেছে। ')
              : say('Later maps do not show one clear bank here. ', 'পরের মানচিত্রে এখানে একটি স্পষ্ট তীর দেখা যায় না। ')}
            {say('That is too long ago to say where the bank will stand next year. Draw a new line that starts in the water and ends well behind today’s bank.', 'এত আগের তথ্য দিয়ে আগামী বছর তীর কোথায় থাকবে বলা যায় না। নতুন রেখা আঁকুন: শুরু পানিতে, শেষ আজকের তীরের বেশ ভেতরে।')}
          </p>
        </>
      ) : forecast.givesDistance ? (
        <>
          <p className="text-xl font-extrabold leading-snug tracking-[-0.01em] text-foam">{shiftWords(year, forecast.lastPeriod)}</p>
          {Math.abs(year.shift) >= 5 && <p className="mt-1 text-[15px] text-sand">{say(`That is ${lengthLike(year.shift)}.`, `এটি ${lengthLike(year.shift, 'bn')}।`)}</p>}
          <p className="mt-2.5 text-[15px] leading-relaxed text-mist">{say(`Counted from the last clear bank, ${periodName(forecast.lastPeriod)}. The real place can lie anywhere in the range below.`, `শেষ স্পষ্ট তীর থেকে গোনা, ${periodName(forecast.lastPeriod)}। আসল অবস্থান নিচের সীমার যেকোনো জায়গায় হতে পারে।`)}</p>
        </>
      ) : (
        <>
          <p className="text-xl font-extrabold leading-snug tracking-[-0.01em] text-foam">{say('The bank may move either way: only a range can be given', 'তীর যেকোনো দিকে সরতে পারে: শুধু একটি সীমা বলা যায়')}</p>
          <p className="mt-2.5 text-[15px] leading-relaxed text-mist">
            {say('On this river, past bank lines were best predicted by “no change”, so no distance is forecast. That does not mean the bank is safe. Use the range below, and check on the ground.', 'এই নদীতে আগের তীররেখা “কোনো পরিবর্তন নেই” ধরলেই সবচেয়ে ভালো মিলেছে, তাই দূরত্বের পূর্বাভাস দেওয়া হয়নি। এর মানে তীর নিরাপদ নয়। নিচের সীমা দেখুন, আর মাঠে যাচাই করুন।')}
          </p>
        </>
      )}

      <ListenButton className="mt-4" about={say('riverbank prediction', 'নদীতীরের অনুমান')} text={spoken(forecast)} />
      <RadarBank radar={result.radar_november_update} forecast={forecast} />

      {!forecast.old && <Ranges forecast={forecast} result={result} />}
      {!forecast.old && (drawings.transect.horizons?.length ?? 0) > 0 && (
        <button type="button" onClick={seeOnMap} className="btn btn-quiet mt-5">
          {say('See it on the map', 'মানচিত্রে দেখুন')}
          <ArrowRight aria-hidden="true" className="h-4 w-4" />
        </button>
      )}
      <More className="mt-8" title={say('More about this bank', 'এই তীর নিয়ে আরও')} hint={say('Rain, soil and how it was worked out', 'বৃষ্টি, মাটি ও হিসাবের ধরন')}>
        {forecast.old && (
          <>
            <p className="mb-3 text-sm leading-relaxed text-mist">{say(`These ranges are counted from ${periodName(forecast.lastPeriod)}, not from today.`, `এই সীমাগুলো ${periodName(forecast.lastPeriod)} থেকে গোনা, আজ থেকে নয়।`)}</p>
            <Ranges forecast={forecast} result={result} />
          </>
        )}
        <BankContext result={result} />
      </More>
    </div>
  );
}

function shiftWords(h: BankHorizon, lastPeriod: string): string {
  const when = dueName(h, lastPeriod);
  if (Math.abs(h.shift) < 5) return say(`Around ${when} the bank may stand about where it was last seen`, `${when} নাগাদ তীর প্রায় শেষ দেখা জায়গাতেই থাকতে পারে`);
  return h.shift > 0
    ? say(`Around ${when} the bank may stand about ${metres(h.shift)} further into the land`, `${when} নাগাদ তীর প্রায় ${metres(h.shift)} মাটির ভেতরে সরে আসতে পারে`)
    : say(`Around ${when} the bank may stand about ${metres(h.shift)} further out in the river`, `${when} নাগাদ তীর প্রায় ${metres(h.shift)} নদীর দিকে সরে যেতে পারে`);
}

/** The answer for listening: one sentence for each time ahead. */
function spoken(forecast: BankForecast): string {
  const check = say('Check on the ground.', 'মাঠে যাচাই করুন।');
  if (forecast.old) return say(`The last clear bank on this line is from ${periodName(forecast.lastPeriod)}. That is too long ago for a forecast. ${check}`, `এই রেখায় শেষ স্পষ্ট তীর দেখা গেছে ${periodName(forecast.lastPeriod)} সালে। এত পুরোনো তথ্যে পূর্বাভাস দেওয়া যায় না। ${check}`);
  if (!forecast.givesDistance) return say(`The distance cannot be predicted on this river. That does not mean the bank is safe. ${check}`, `এই নদীতে দূরত্ব অনুমান করা যায় না। এর মানে তীর নিরাপদ নয়। ${check}`);
  const counted = say(`Counted from the last clear bank, ${periodName(forecast.lastPeriod)}.`, `শেষ স্পষ্ট তীর থেকে গোনা, ${periodName(forecast.lastPeriod)}।`);
  return [...forecast.horizons.filter((h) => !h.passed).map((h) => `${shiftWords(h, forecast.lastPeriod)}${say('.', '।')}`), counted, check].join(' ');
}

function Ranges({ forecast, result }: { forecast: BankForecast; result: any }) {
  const scored = result.combined_risk?.status === 'available';
  return (
    <dl className="mt-6 border-t border-line">
      {forecast.horizons.map((h) => {
        const low = h.wide ? h.wide[0] - forecast.lastAt : null;
        const high = h.wide ? h.wide[1] - forecast.lastAt : null;
        // where no distance is forecast all three are the same circle round today's bank: say it once
        const again = h !== forecast.horizons[0] && Math.abs(h.shift) < 5 && Math.abs(forecast.horizons[0].shift) < 5;
        const homes = h.raw.exposure?.available && !again ? h.raw.exposure : null;
        return (
          <div key={h.label} className="grid grid-cols-[7rem_minmax(0,1fr)] gap-4 border-b border-hair py-3.5">
            <dt className="text-[15px] font-bold text-foam">{dueName(h, forecast.lastPeriod)}{h.passed && <span className="block text-xs font-normal text-haze">{say('already past', 'সময় পেরিয়ে গেছে')}</span>}</dt>
            <dd className="text-sm leading-relaxed text-mist">
              {low !== null && high !== null && (
                <span className="block text-foam">
                  {low < -5 && high > 5
                    ? say(`from ${metres(low)} further out to ${metres(high)} further into the land`, `নদীর দিকে ${metres(low)} থেকে মাটির ভেতরে ${metres(high)} পর্যন্ত`)
                    : high <= 5
                      ? say(`up to ${metres(low)} further out in the river`, `নদীর দিকে ${metres(low)} পর্যন্ত`)
                      : say(`from ${metres(low)} to ${metres(high)} further into the land`, `মাটির ভেতরে ${metres(low)} থেকে ${metres(high)} পর্যন্ত`)}
                  {h.wide && h.wide[1] >= forecast.length - 1 && say(' or more (the line ends there)', ' বা তার বেশি (রেখা সেখানে শেষ)')}
                </span>
              )}
              {h.raw.prob_retreat_gt_25m_pct != null && !scored && (
                <span className="mt-1 block">
                  {say(
                    `Rough chance of losing more than 25 m: ${Math.round(h.raw.prob_retreat_gt_25m_pct)}%, 50 m: ${Math.round(h.raw.prob_retreat_gt_50m_pct)}%, 100 m: ${Math.round(h.raw.prob_retreat_gt_100m_pct)}%`,
                    `ভাঙার মোটামুটি সম্ভাবনা, ২৫ মিটারের বেশি: ${Math.round(h.raw.prob_retreat_gt_25m_pct)}%, ৫০ মিটার: ${Math.round(h.raw.prob_retreat_gt_50m_pct)}%, ১০০ মিটার: ${Math.round(h.raw.prob_retreat_gt_100m_pct)}%`,
                  )}
                </span>
              )}
              {homes && (
                <span className="mt-1 block">
                  {say(
                    `${Math.abs(h.shift) < 5 ? 'Within about 220 m of the bank as last seen' : 'Between the bank and that place, and up to about 220 m around'}: ${count(homes.buildings, 'building')}, about ${count(roundPeople(Number(homes.estimated_residents ?? 0)), 'person', 'people')}, ${count(homes.schools, 'school')}, ${count(homes.hospitals_clinics, 'clinic')}, ${homes.road_km ?? 0} km of road (${levelName(homes.risk_tier)} risk)`,
                    `${Math.abs(h.shift) < 5 ? 'শেষ দেখা তীরের প্রায় ২২০ মিটারের মধ্যে' : 'তীর ও ওই জায়গার মাঝে এবং আশপাশের প্রায় ২২০ মিটারে'}: ${homes.buildings ?? 0}টি ভবন, প্রায় ${roundPeople(Number(homes.estimated_residents ?? 0))} জন মানুষ, ${homes.schools ?? 0}টি স্কুল, ${homes.hospitals_clinics ?? 0}টি ক্লিনিক, ${homes.road_km ?? 0} কিমি রাস্তা (ঝুঁকি ${levelName(homes.risk_tier)})`,
                  )}
                </span>
              )}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

/** Radar sees through the clouds, so after the monsoon it can show the bank before the first clear picture. */
function RadarBank({ radar, forecast }: { radar: any; forecast: BankForecast }) {
  if (radar?.status !== 'available') return null;
  const moved = metres(radar.change_since_last_optical_m);
  const [from, to] = String(radar.window ?? '').split(' to ');
  const seenIn = to ? dateRange(from, to) : from;
  // the server names a direction from 15 m on, but that is still within the error
  const season = /^\d{4}/.exec(from)?.[0] ?? '';
  const clear = Math.abs(Number(radar.change_since_last_optical_m)) >= 30;
  const cut = clear && radar.direction === 'retreat_toward_land';
  return (
    <div className="mt-6 border-l-2 border-place py-1 pl-4">
      <p className="text-[15px] font-bold text-foam">
        {cut
          ? say(`After the ${season} monsoon the bank stood ${moved} further into the land`, `${season} সালের বর্ষার পর তীর ${moved} মাটির ভেতরে সরে এসেছে`)
          : clear && radar.direction === 'accretion_toward_water'
            ? say(`After the ${season} monsoon the land reached ${moved} further out`, `${season} সালের বর্ষার পর মাটি নদীর দিকে ${moved} এগিয়েছে`)
            : say(`The ${season} monsoon did not move the bank clearly`, `${season} সালের বর্ষায় তীরের স্পষ্ট নড়াচড়া নেই`)}
      </p>
      <p className="mt-1 text-sm leading-relaxed text-mist">
        {say(
          `Radar pictures of ${seenIn} (${radar.scenes}) show it ${metres(radar.position_m)} from the start of your line; the last clear picture (${periodName(forecast.lastPeriod)}) had it at ${metres(forecast.lastAt)}. Changes under about 30 m are within the error.`,
          `${seenIn} সময়ের ${radar.scenes}টি রাডার ছবিতে তীর আপনার রেখার শুরু থেকে ${metres(radar.position_m)} দূরে; শেষ পরিষ্কার ছবিতে (${periodName(forecast.lastPeriod)}) ছিল ${metres(forecast.lastAt)}। প্রায় ৩০ মিটারের কম পরিবর্তন ধরা যায় না।`,
        )}
        {radar.skill?.mae_radar_m != null &&
          say(
            ` In past years this was off by ${radar.skill.mae_radar_m} m on average, against ${radar.skill.mae_half_trend_m} m for the forecast of the December before (${radar.skill.sites}, ${radar.skill.years}).`,
            ` আগের বছরগুলোয় এতে গড় ভুল ছিল ${radar.skill.mae_radar_m} মিটার, আর আগের ডিসেম্বরের পূর্বাভাসে ${radar.skill.mae_half_trend_m} মিটার (${String(radar.skill.sites ?? '').replace('Sariakandi', 'সারিয়াকান্দি').replace('Kazipur', 'কাজীপুর')}, ${radar.skill.years})।`,
          )}
      </p>
    </div>
  );
}
