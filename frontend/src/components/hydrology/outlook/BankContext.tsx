import type { ReactNode } from 'react';
import { say } from '../../../i18n/localise';
import { longDate } from '../../../utils/format';

const PHASE: Record<string, [en: string, bn: string]> = {
  peak_monsoon: ['peak of the monsoon', 'ভরা বর্ষা'],
  monsoon_transition: ['before or after the monsoon', 'বর্ষার আগে বা পরে'],
  dry_low_flow: ['dry season, low river', 'শুকনো মৌসুম, নদীতে পানি কম'],
};

/** Rain, soil and season: shown for reference. The server says whether they entered the forecast. */
export function BankContext({ result }: { result: any }) {
  const c = result.monsoon_covariate;
  const radar = result.radar_november_update;
  const unused = c?.applied_to_forecast === false;
  const rain =
    !c?.chirps_is_stale && c?.chirps_mean_mm_day != null
      ? say(`${c.chirps_mean_mm_day} mm a day (last ${c.chirps_days_used} days)`, `দিনে ${c.chirps_mean_mm_day} মিমি (শেষ ${c.chirps_days_used} দিন)`)
      : c?.rain_7d_forecast_mm != null
        ? say(`${c.rain_7d_forecast_mm} mm expected in the next 7 days`, `আগামী ৭ দিনে ${c.rain_7d_forecast_mm} মিমি হতে পারে`)
        : c?.imerg_7d_rainfall_mm != null
          ? say(`${c.imerg_7d_rainfall_mm} mm in the last 7 days`, `গত ৭ দিনে ${c.imerg_7d_rainfall_mm} মিমি`)
          : say('no recent rain data', 'সাম্প্রতিক বৃষ্টির তথ্য নেই');
  const phase = PHASE[String(c?.season_phase)];
  const facts: Array<[string, ReactNode]> = c
    ? [
        [say('Rain', 'বৃষ্টি'), rain],
        ...(c.chirps_is_stale && c.chirps_latest_date_utc ? [[say('Older rain record', 'আগের বৃষ্টির হিসাব'), say(`${c.chirps_total_mm} mm in ${c.chirps_days_used} days to ${longDate(c.chirps_latest_date_utc)}`, `${longDate(c.chirps_latest_date_utc)} পর্যন্ত ${c.chirps_days_used} দিনে ${c.chirps_total_mm} মিমি`)] as [string, ReactNode]] : []),
        ...(c.soil_saturation_api_mm != null ? [[say('Wetness of the soil', 'মাটির আর্দ্রতা'), `${c.soil_saturation_api_mm} mm`] as [string, ReactNode]] : []),
        ...(c.soil_sand_median != null ? [[say('Topsoil near the bank', 'তীরের কাছের উপরের মাটি'), say(`${c.soil_sand_median}% sand, ${c.soil_clay_median}% clay`, `${c.soil_sand_median}% বালু, ${c.soil_clay_median}% কাদা`)] as [string, ReactNode]] : []),
        ...(c.soil_erodibility_factor != null ? [[say('Weakness of the soil (1 = usual)', 'মাটির দুর্বলতা (১ = সাধারণ)'), c.soil_erodibility_factor] as [string, ReactNode]] : []),
        ...(phase || c.season_phase ? [[say('Season', 'মৌসুম'), phase ? say(...phase) : String(c.season_phase).replaceAll('_', ' ')] as [string, ReactNode]] : []),
        ...(c.combined_90d_multiplier != null ? [[unused ? say('All factors together (not used)', 'সব মিলিয়ে গুণক (ব্যবহার হয়নি)') : say('All factors together', 'সব মিলিয়ে গুণক'), `${c.combined_90d_multiplier} ×`] as [string, ReactNode]] : []),
      ]
    : [];
  return (
    <div className="space-y-4 text-sm leading-relaxed text-mist">
      {facts.length > 0 && (
        <>
          <p>
            {unused
              ? say('Rain, soil and season are shown for reference only. They do not enter the forecast, because their effect has never been tested.', 'বৃষ্টি, মাটি ও মৌসুম শুধু জানার জন্য দেখানো হলো। এগুলোর প্রভাব কখনো পরীক্ষা করা হয়নি, তাই পূর্বাভাসে ধরা হয় না।')
              : say('Rain, soil and season were used for the 90-day forecast.', '৯০ দিনের পূর্বাভাসে বৃষ্টি, মাটি ও মৌসুম ধরা হয়েছে।')}
          </p>
          <dl>
            {facts.map(([name, value]) => (
              <div key={name} className="flex items-baseline justify-between gap-4 border-t border-hair py-2">
                <dt>{name}</dt>
                <dd className="text-right font-semibold text-foam">{value}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
      {radar?.status === 'not_built' ? (
        <p>{say('The radar bank line from after the last monsoon has not been made for this place yet.', 'এই এলাকার জন্য শেষ বর্ষার পরের রাডার তীররেখা এখনো তৈরি হয়নি।')}</p>
      ) : (
        radar?.status !== 'available' &&
        radar?.notice && (
          <p>
            {say('Radar bank line: ', 'রাডার তীররেখা: ')}
            {radar.notice}
          </p>
        )
      )}
      {result.model_description && (
        <p>
          {say('Method: ', 'হিসাবের পদ্ধতি (ইংরেজিতে): ')}
          <span lang="en">{result.model_description}</span>
        </p>
      )}
      {result.basis_series && (
        <p>
          {say('Bank lines used: ', 'ব্যবহৃত তীররেখা: ')}
          <span lang="en">{result.basis_series}</span>
        </p>
      )}
    </div>
  );
}
