import { say } from '../../../i18n/localise';
import type { BankRow } from './bankLine';

/** No forecast: say what the satellite maps showed on the line instead, and how to draw a better one. */
export function NoForecast({ result, rows }: { result: any; rows: BankRow[] }) {
  const n = (kind: BankRow['kind']) => rows.filter((r) => r.kind === kind).length;
  const why = [
    { count: n('water'), text: say('water covered the whole line', 'পুরো রেখা জুড়ে পানি ছিল'), tip: say('End the line further inland, behind today’s bank.', 'রেখাটি আরও ভেতরে, আজকের তীরের পেছনে শেষ করুন।') },
    { count: n('many'), text: say('the line crossed more than one bank', 'রেখা একাধিক তীর পার হয়েছে'), tip: say('Make the line shorter, so that it crosses only one bank.', 'রেখাটি ছোট করুন, যেন শুধু একটি তীর পার হয়।') },
    { count: n('land'), text: say('the line began on land', 'রেখার শুরু ছিল মাটিতে'), tip: say('Start further out, in open water.', 'আরও দূরে, খোলা পানিতে শুরু করুন।') },
    { count: n('unseen'), text: say('there was no clear picture', 'পরিষ্কার ছবি ছিল না'), tip: say('Try a line a few hundred metres up or down the river.', 'নদীর উজানে বা ভাটিতে কয়েক শ মিটার দূরে চেষ্টা করুন।') },
  ]
    .filter((w) => w.count > 0)
    .sort((a, b) => b.count - a.count);
  return (
    <div>
      <p className="text-xl font-extrabold leading-snug tracking-[-0.01em] text-foam">{say('No forecast for this line', 'এই রেখার জন্য পূর্বাভাস নেই')}</p>
      <p className="mt-2.5 text-[15px] leading-relaxed text-mist">
        {rows.length > 0
          ? say(`One clear bank was found on only ${n('bank')} of ${rows.length} maps. At least 4 yearly maps are needed to say anything about the future.`, `${rows.length}টি মানচিত্রের মধ্যে মাত্র ${n('bank')}টিতে একটি স্পষ্ট তীর পাওয়া গেছে। সামনের কথা বলতে অন্তত ৪টি বছরের মানচিত্র লাগে।`)
          : say('No clear riverbank was found along this line. Draw it across one bank, starting in the water and ending on land.', 'এই রেখায় স্পষ্ট নদীতীর পাওয়া যায়নি। একটি তীরের আড়াআড়ি আঁকুন: শুরু পানিতে, শেষ মাটিতে।')}
      </p>
      {why.length > 0 && (
        <>
          <dl className="mt-5">
            {why.map((w) => (
              <div key={w.text} className="flex items-baseline justify-between gap-4 border-t border-hair py-2.5 text-sm">
                <dt className="text-mist">{say(`Maps where ${w.text}`, `যেসব মানচিত্রে ${w.text}`)}</dt>
                <dd className="font-bold text-foam">{w.count}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-4 border-l-2 border-place py-1 pl-4 text-[15px] leading-relaxed text-foam">{why[0].tip}</p>
        </>
      )}
      {result.live_satellite_anchor_count > 0 && <p className="mt-3 text-xs text-haze">{say(`Bank lines from 2025–2026: ${result.live_satellite_anchor_count}`, `২০২৫–২০২৬-এর তীররেখা: ${result.live_satellite_anchor_count}`)}</p>}
    </div>
  );
}
