import { api } from '../../../api/client';
import { say } from '../../../i18n/localise';
import { useRemote } from '../../../state/useRemote';
import type { ModuleId } from '../../../types/canalwatch';
import { longDate } from '../../../utils/format';
import { Nothing, WhenReady } from '../../ui/Notes';
import { horizonName } from './words';

/** What became of the forecasts HydroLens has made: each one is compared with the bank or canal once its day has come. */
export function Scorecard({ module }: { module: ModuleId }) {
  const card = useRemote<any>('forecast scorecard', () => api.getForecastScorecard());
  return (
    <div className="grid gap-x-12 gap-y-4 border-t border-line pt-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,8fr)]">
      <h3 className="text-[22px] font-extrabold leading-snug tracking-[-0.01em] text-foam">{say('Did earlier forecasts come true?', 'আগের পূর্বাভাস কি মিলেছে?')}</h3>
      <WhenReady of={card}>
        {(data) => {
          const log = data.rows?.[module === 'charlife' ? 'erosion' : 'canal_fill'];
          const banks = Object.entries<any>(data.erosion ?? {});
          const canals = data.canal_fill;
          const scored = module === 'charlife' ? banks.length > 0 : canals?.n > 0;
          const waiting = log ? (log.pending ?? 0) + (log.partial ?? 0) : null;
          if (!scored) {
            return (
              <Nothing title={say('Not known yet', 'এখনো জানা যায়নি')}>
                {say('A forecast can only be checked once its date has passed and a new satellite picture is there. ', 'পূর্বাভাসের তারিখ পার হলে এবং নতুন স্যাটেলাইট ছবি এলে তবেই মিলিয়ে দেখা যায়। ')}
                {waiting
                  ? say(`${waiting} forecasts are waiting for their day. The result will be shown here, good or bad.`, `${waiting}টি পূর্বাভাস তাদের দিনের অপেক্ষায় আছে। ফল ভালো হোক বা খারাপ, এখানে দেখানো হবে।`)
                  : say('No comparison has been made on this server so far. Until then, treat every forecast here as untested.', 'এই সার্ভারে এখনো কোনো তুলনা হয়নি। ততদিন এখানকার সব পূর্বাভাসকে অপরীক্ষিত ধরুন।')}
              </Nothing>
            );
          }
          return (
            <div className="text-[15px] leading-relaxed text-mist">
              {module === 'charlife' ? (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[480px] text-left text-sm">
                    <caption className="sr-only">{say('Bank forecasts compared with what happened', 'তীরের পূর্বাভাস ও বাস্তবের তুলনা')}</caption>
                    <thead className="text-xs text-haze">
                      <tr>
                        {[say('Forecast for', 'কতদিনের'), say('Compared', 'তুলনা হয়েছে'), say('Off by, on average', 'গড় ভুল'), say('Off by if we had said “no change”', '“বদলাবে না” বললে ভুল'), say('Inside the range', 'সীমার মধ্যে')].map((h) => (
                          <th key={h} scope="col" className="py-2 pr-4 font-semibold">
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="tabular">
                      {banks.map(([key, s]) => (
                        <tr key={key} className="border-t border-hair">
                          <th scope="row" className="py-2.5 pr-4 font-semibold text-foam">
                            {horizonName({ label: key.replaceAll('_', ' ') })}
                          </th>
                          <td className="pr-4">{s.n}</td>
                          <td className="pr-4 font-semibold text-foam">{s.mae_m} m</td>
                          <td className="pr-4">{s.no_change_mae_m} m</td>
                          <td>{s.inside_90_band_pct}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p>{say(`${canals.n} one-year outlooks have been compared with what happened.${canals.mean_abs_err_ha_1yr != null ? ` On average the water loss was off by ${canals.mean_abs_err_ha_1yr} hectares.` : ''}`, `${canals.n}টি এক বছরের ধারণা বাস্তবের সঙ্গে মেলানো হয়েছে।${canals.mean_abs_err_ha_1yr != null ? ` পানি কমার হিসাবে গড় ভুল ${canals.mean_abs_err_ha_1yr} হেক্টর।` : ''}`)}</p>
              )}
              {data.generated_at_utc && <p className="mt-3 text-xs text-haze">{say(`Compared on ${longDate(data.generated_at_utc)}`, `তুলনার তারিখ ${longDate(data.generated_at_utc)}`)}</p>}
            </div>
          );
        }}
      </WhenReady>
    </div>
  );
}
