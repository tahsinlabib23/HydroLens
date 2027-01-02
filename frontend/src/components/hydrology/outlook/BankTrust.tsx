import type { ReactNode } from 'react';
import { say } from '../../../i18n/localise';
import type { BankForecast } from './bankLine';
import { levelName, metres } from './words';

/** What speaks for and against relying on this. */
export function BankTrust({ result, forecast }: { result: any; forecast: BankForecast }) {
  const rows: Array<{ name: string; value: ReactNode; note?: ReactNode }> = [];
  const risk = result.combined_risk;
  const active = result.recent_activity_risk;
  const regime = result.regime_shift;
  // both are about "the last three years" of the series: with an old series that would read as today
  if (!forecast.old) {
    if (risk?.status === 'available') {
      const s = risk.skill ?? {};
      rows.push({
        name: say('Inspection priority', 'পরিদর্শনের অগ্রাধিকার'),
        value: levelName(risk.level),
        note: (
          <>
            {risk.p_retreat_gt50m_pct != null && say(`Chance of losing more than 50 m within a year of the last clear bank: ${risk.p_retreat_gt50m_pct}%. `, `শেষ স্পষ্ট তীরের পর এক বছরের মধ্যে ৫০ মিটারের বেশি ভাঙার সম্ভাবনা ${risk.p_retreat_gt50m_pct}%। `)}
            {say('From an AI map of next year’s erosion, the biggest recent loss, the recent speed and how much this bank usually moves. ', 'আগামী বছরের ভাঙনের এআই মানচিত্র, সাম্প্রতিক সবচেয়ে বড় ভাঙন, সাম্প্রতিক গতি ও তীর সাধারণত কতটা সরে, তা মিলিয়ে। ')}
            {s.weak
              ? say(`On the Teesta it did only slightly better than chance (score ${s.held_out_auc}; 0.5 is a guess), so take it as a rough guide.`, `তিস্তায় এটি আন্দাজের চেয়ে সামান্য ভালো (স্কোর ${s.held_out_auc}; ০.৫ মানে আন্দাজ), তাই মোটামুটি ধারণা হিসেবে নিন।`)
              : say(`Tested on river stretches it had not seen (score ${s.held_out_auc}; 0.5 is a guess, 1 is perfect). Of the riskiest fifth of banks, ${s.top20_hit_rate_pct}% lost more than 50 m; of all banks ${s.base_rate_pct}%.`, `আগে না দেখা নদী-অংশে পরীক্ষিত (স্কোর ${s.held_out_auc}; ০.৫ মানে আন্দাজ, ১ মানে নিখুঁত)। সবচেয়ে ঝুঁকির পাঁচ ভাগের এক ভাগ তীরের ${s.top20_hit_rate_pct}% ৫০ মিটারের বেশি ভেঙেছে; সব তীরের মধ্যে ${s.base_rate_pct}%।`)}
            {risk.braided && say(' The river splits into several channels here, so there is rarely one clear bank and the range is wider.', ' এখানে নদী কয়েকটি ধারায় ভাগ, তাই একটি স্পষ্ট তীর কমই থাকে এবং সীমা চওড়া।')}
            {risk.stopped && say(` The bank has stayed within ${risk.inputs?.recent_span_m} m for 4 years (protected or steady), which lowers the priority.`, ` তীরটি ৪ বছর ধরে ${risk.inputs?.recent_span_m} মিটারের মধ্যে আছে (সুরক্ষিত বা স্থির), তাই অগ্রাধিকার কমানো হয়েছে।`)}
          </>
        ),
      });
    }
    if (active?.status === 'available') {
      const level = { very_active: say('very active', 'খুব সক্রিয়'), active: say('active', 'সক্রিয়') }[String(active.level)] ?? say('quiet', 'শান্ত');
      rows.push({
        name: say('Last three years', 'গত তিন বছর'),
        value: level,
        note: say(`Biggest loss in one year: ${active.max_3yr_retreat_m} m. This warns well where a bank is already eroding, but misses banks that start for the first time.`, `এক বছরে সবচেয়ে বেশি ভাঙন: ${active.max_3yr_retreat_m} মিটার। যেখানে আগে থেকেই ভাঙছে সেখানে এটি ভালো সতর্ক করে, কিন্তু প্রথমবার ভাঙা শুরু হলে ধরতে পারে না।`),
      });
    }
    if (regime?.regime) {
      const kind = { accelerating_cut: say('eroding faster', 'দ্রুত ভাঙছে'), accreting: say('land growing', 'চর জাগছে'), decelerating: say('slowing down', 'ধীর হচ্ছে'), steady: say('steady', 'একই রকম') }[String(regime.regime)] ?? String(regime.regime).replaceAll('_', ' ');
      rows.push({
        name: say('Pattern', 'ধরন'),
        value: kind,
        note: say(`${regime.recent_3y_rate_m_per_year} m a year lately, ${regime.long_term_rate_m_per_year} m a year over the long run (towards the land).`, `সম্প্রতি বছরে ${regime.recent_3y_rate_m_per_year} মিটার, লম্বা সময়ে গড়ে বছরে ${regime.long_term_rate_m_per_year} মিটার (মাটির দিকে)।`),
      });
    }
  }
  const back = result.backtest;
  if (back?.status === 'available') {
    rows.push({
      name: say('Tested on past years', 'আগের বছরে পরীক্ষা'),
      value: say(`off by ${metres(back.mae_m)}`, `গড় ভুল ${metres(back.mae_m)}`),
      note: say(
        `On average, over ${back.evaluated_points} earlier years on this line.${back.skill_vs_baseline_pct != null ? (back.skill_vs_baseline_pct >= 0 ? ` ${Math.round(back.skill_vs_baseline_pct)}% closer than assuming no change.` : ` ${Math.round(-back.skill_vs_baseline_pct)}% worse than assuming no change.`) : ''}${back.coverage_90_pct != null ? ` The range held the true place ${Math.round(back.coverage_90_pct)}% of the time.` : ''}`,
        `এই রেখায় আগের ${back.evaluated_points} বছরের গড়।${back.skill_vs_baseline_pct != null ? (back.skill_vs_baseline_pct >= 0 ? ` কোনো পরিবর্তন নেই ধরার চেয়ে ${Math.round(back.skill_vs_baseline_pct)}% কাছাকাছি।` : ` কোনো পরিবর্তন নেই ধরার চেয়ে ${Math.round(-back.skill_vs_baseline_pct)}% খারাপ।`) : ''}${back.coverage_90_pct != null ? ` ${Math.round(back.coverage_90_pct)}% বার আসল জায়গা সীমার মধ্যে ছিল।` : ''}`,
      ),
    });
  }
  // the server counts them only where it adds them to an older series: a 0 beside a bank of 2025 would be wrong
  const newer = Number(result.live_satellite_anchor_count) || 0;
  if (newer > 0 || !(Number(forecast.lastPeriod.slice(0, 4)) >= 2025)) rows.push({ name: say('Bank lines from 2025–2026', '২০২৫–২০২৬-এর তীররেখা'), value: String(newer), note: say('Newer Sentinel pictures that could be used on this line.', 'এই রেখায় ব্যবহার করা গেছে এমন নতুন Sentinel ছবি।') });
  return (
    <div>
      <h4 className="text-sm font-bold text-foam">{say('How far to trust it', 'কতটা ভরসা করা যায়')}</h4>
      <dl className="mt-2">
        {rows.map((r) => (
          <div key={r.name} className="border-t border-hair py-3">
            <div className="flex items-baseline justify-between gap-4 text-sm">
              <dt className="text-mist">{r.name}</dt>
              <dd className="text-right font-bold text-foam">{r.value}</dd>
            </div>
            {r.note && <dd className="mt-1 text-xs leading-relaxed text-haze">{r.note}</dd>}
          </div>
        ))}
      </dl>
    </div>
  );
}
