import type { ReactNode } from 'react';
import { MapPin } from 'lucide-react';
import { api } from '../../../api/client';
import { say } from '../../../i18n/localise';
import { useRemote } from '../../../state/useRemote';
import { useWorkspace } from '../../../state/Workspace';
import { dateRange, longDate } from '../../../utils/format';
import { Reading, SourceLine } from '../../ui/Data';
import { areaLike } from '../../../utils/everyday';
import { ListenButton } from '../../common/ListenButton';
import { Nothing, WhenReady } from '../../ui/Notes';
import { More } from '../More';
import { SpotFromAbove } from '../SpotFromAbove';
import { CanalGuide } from './CanalGuide';
import { levelName } from './words';

const PLACE = '#f5a623';
/** As many places as a team can visit in a day. */
const VISIT = 4;
const area = (n: number) => (n > 0 && n < 0.01 ? say('under 0.01', '০.০১-এর কম') : Number(n).toFixed(n >= 100 ? 0 : 2));

const tenths = (n: unknown) => Number(Number(n ?? 0).toFixed(1));

/** Canals: the water signal that was lost (measured), then the experimental outlook for 12 months, then where to go first. */
export function CanalOutlook({ placeId }: { placeId: string }) {
  const { canalFillForecast, goTo } = useWorkspace();
  const shared = canalFillForecast?.region_id === placeId ? canalFillForecast : null;
  const own = useRemote<any>(shared ? null : `canal outlook ${placeId}`, () => api.getCanalFillForecast(placeId));
  const answer = (data: any) =>
    data.status === 'available' ? (
      <Shown data={data} />
    ) : (
      <Nothing title={say('No satellite check of these canals yet', 'এই খালগুলোর কোনো স্যাটেলাইট পর্যবেক্ষণ এখনো নেই')}>
        {say('The outlook starts from a check that compares two satellite pictures. Start one first.', 'দুটি স্যাটেলাইট ছবি তুলনা করা একটি পর্যবেক্ষণ থেকে এই ধারণা শুরু হয়। আগে একটি শুরু করুন।')}
        <button type="button" onClick={() => goTo('review')} className="btn btn-sm btn-quiet mt-3 block">
          {say('Go to satellite checks', 'স্যাটেলাইট পর্যবেক্ষণে যান')}
        </button>
      </Nothing>
    );
  return (
    <div>
      <h3 className="max-w-2xl text-[22px] font-extrabold leading-snug tracking-[-0.01em] text-foam">{say('Canals: what was lost, and the next 12 months', 'খাল: কী কমেছে, আর সামনের ১২ মাস')}</h3>
      <div className="mt-5">
        {shared ? answer(shared) : (
          <WhenReady of={own} waiting={say('Working out the canal water…', 'খালের পানির হিসাব করা হচ্ছে…')}>
            {answer}
          </WhenReady>
        )}
      </div>
    </div>
  );
}

function Shown({ data }: { data: any }) {
  const { showOnMap, simple } = useWorkspace();
  const lost = data.detected_water_loss;
  const checked = data.forecast_validation;
  /** how well the outlook did where people checked by hand; only what the server says */
  const score: number | null = checked?.points_checked && typeof checked.auc_real_vs_water_and_fields === 'number' ? checked.auc_real_vs_water_and_fields : null;
  /** without two pictures about a year apart the server measures no signs and sends 0 for them */
  const measured = !String(data.change_signal_source ?? '').startsWith('none');
  const signs = (ha: unknown, alongCanals: unknown) =>
    measured && ha != null
      ? alongCanals != null && Math.abs(Number(alongCanals) - Number(ha)) < 0.01
        ? say(`${tenths(ha)} ha along the canals`, `খাল বরাবর ${tenths(ha)} হেক্টর`)
        : say(`${tenths(ha)} ha in the whole area, not only beside canals`, `পুরো এলাকায় ${tenths(ha)} হেক্টর, শুধু খালের পাশে নয়`)
      : measured
        ? say('The area is not measured here', 'আয়তন এখানে মাপা হয়নি')
        : say('The area is not measured yet: there are no two pictures about a year apart', 'আয়তন এখনো মাপা হয়নি: প্রায় এক বছরের ব্যবধানে দুটি ছবি নেই');
  const hand = lost?.validation?.flagged && lost.validation.flagged_real != null ? lost.validation : null;
  const spots: any[] = (data.top_hotspots ?? []).filter((h: any) => h.lat != null && h.lon != null).slice(0, VISIT);
  const kind = (h: any) =>
    h.threat_type === 'earth_or_built_fill' ? say('Bare ground, possibly filled', 'খোলা মাটি, ভরাট হতে পারে') : h.threat_type === 'vegetation_choking' ? say('Plants on the water', 'পানির উপর উদ্ভিদ') : say('Water no longer seen', 'পানি আর দেখা যায়নি');
  const strength = (score: number) => (score >= 70 ? say('strong sign', 'জোরালো লক্ষণ') : score >= 45 ? say('clear sign', 'স্পষ্ট লক্ষণ') : say('weak sign', 'দুর্বল লক্ষণ'));

  return (
    <div>
      <div className="grid gap-x-16 gap-y-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,8fr)]">
        {/* measured */}
        <div>
          <h4 className="text-sm font-bold text-foam">{say('Measured: water signal that dropped', 'মাপা: যেখানে পানির সংকেত কমেছে')}</h4>
          {lost?.available ? (
            <div className="mt-3">
              <Reading size="large" label={dateRange(lost.before_date, lost.after_date)} value={Number(lost.water_lost_ha).toFixed(2)} unit="ha" note={say(`about ${Math.round(Number(lost.water_lost_katha)).toLocaleString('en-US')} katha, along canals on the map`, `প্রায় ${Math.round(Number(lost.water_lost_katha)).toLocaleString('en-US')} কাঠা, মানচিত্রে থাকা খাল বরাবর`)} />
              {areaLike(lost.water_lost_ha) && <p className="mt-2 text-[15px] text-sand">{say(`That is ${areaLike(lost.water_lost_ha)}.`, `এটি ${areaLike(lost.water_lost_ha, 'bn')}।`)}</p>}
              <p className="mt-4 text-[15px] leading-relaxed text-mist">
                {say(
                  `${hand ? `Of ${hand.flagged} places it marked in a check by hand, ${hand.flagged_real} were really filled or covered by plants. Most others were muddy water. ` : ''}Use it to choose where to go, not as proof of filling.`,
                  `${hand ? `হাতে যাচাইয়ের সময় চিহ্নিত ${hand.flagged}টি জায়গার মধ্যে ${hand.flagged_real}টি সত্যিই ভরাট বা উদ্ভিদে ঢাকা ছিল। বাকিগুলো বেশির ভাগ ঘোলা পানি। ` : ''}কোথায় যাবেন তা বাছতে ব্যবহার করুন, ভরাটের প্রমাণ হিসেবে নয়।`,
                )}
              </p>
              <ListenButton
                className="mt-4"
                about={say('canal water', 'খালের পানি')}
                text={`${dateRange(lost.before_date, lost.after_date)}: ${say(
                  `the water signal dropped on about ${Number(lost.water_lost_ha).toFixed(1)} hectares along mapped canals${areaLike(lost.water_lost_ha) ? `, ${areaLike(lost.water_lost_ha)}` : ''}. Often it is only muddy water, so check on the ground.`,
                  `মানচিত্রে থাকা খালের পাশে প্রায় ${Number(lost.water_lost_ha).toFixed(1)} হেক্টরে পানির সংকেত কমেছে${areaLike(lost.water_lost_ha) ? `, ${areaLike(lost.water_lost_ha, 'bn')}` : ''}। অনেক সময় এটি শুধু ঘোলা পানি, তাই মাঠে যাচাই করুন।`,
                )}`}
              />
              <p className="mt-2 text-xs leading-relaxed text-haze">{say('The larger number on the map counts every spot in the whole area where water was no longer seen. This one counts only the edges of canals where the signal fell sharply.', 'মানচিত্রের বড় সংখ্যাটি পুরো এলাকায় যেখানে পানি আর দেখা যায়নি তা গোনে। এটি শুধু খালের কিনারা, যেখানে সংকেত অনেক কমেছে।')}</p>
            </div>
          ) : (
            <Nothing className="mt-3" title={say('Not measured yet', 'এখনো মাপা হয়নি')}>
              {say('This needs two satellite pictures about a year apart. Pictures only a few months apart mostly show the seasons.', 'এর জন্য প্রায় এক বছরের ব্যবধানে দুটি স্যাটেলাইট ছবি লাগে। কয়েক মাসের ব্যবধানে মূলত মৌসুমের পার্থক্য দেখা যায়।')}
            </Nothing>
          )}
        </div>

        {/* experimental */}
        <div>
          <h4 className="text-sm font-bold text-foam">{say('Experimental: signs for the next 12 months', 'পরীক্ষামূলক: সামনের ১২ মাসের লক্ষণ')}</h4>
          <div className="mt-3 grid gap-x-10 gap-y-6 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
            <div className="flex items-end gap-4 self-start">
              <span className="text-[40px] font-bold leading-none tracking-tight text-foam sm:text-5xl">{Math.round(data.overall_risk_score)}</span>
              <span className="pb-1 text-sm leading-snug text-mist">
                {say('of 100', '১০০-র মধ্যে')}
                <br />
                <strong className="text-foam">{say(`${levelName(data.overall_risk_tier)} risk that water shrinks`, `পানি কমার ঝুঁকি ${levelName(data.overall_risk_tier)}`)}</strong>
              </span>
            </div>
            {data.forecast_status === 'experimental' && (
              <p className="border-l-2 border-place py-1 pl-4 text-sm leading-relaxed text-mist">
                <strong className="block text-foam">{score !== null && score <= 0.55 ? say('So far this is no better than a guess', 'এখন পর্যন্ত এটি আন্দাজের চেয়ে ভালো নয়') : say('Not yet proven', 'এখনো প্রমাণিত নয়')}</strong>
                {say(
                  `${score !== null ? `On ${checked.points_checked} canal places checked by hand it scored ${score} at telling real filling from water and fields; 0.5 is a guess. ` : ''}It also reacts to seasonal fields, sandbars and silt.`,
                  `${score !== null ? `হাতে যাচাই করা ${checked.points_checked}টি খালের জায়গায় আসল ভরাটকে পানি ও জমি থেকে আলাদা করতে এর স্কোর ${score}; ০.৫ মানে আন্দাজ। ` : ''}মৌসুমি জমি, চর ও পলিতেও এটি সাড়া দেয়।`,
                )}
              </p>
            )}
          </div>
          {!measured && (
            <p className="mt-5 max-w-2xl text-sm leading-relaxed text-place-text">
              {say('These scores were worked out without the newest change, because no two pictures are about a year apart yet. Read a low score as “not known”, not as “safe”.', 'এই স্কোরগুলোয় সর্বশেষ বদল ধরা নেই, কারণ প্রায় এক বছরের ব্যবধানে দুটি ছবি এখনো নেই। কম স্কোর মানে “জানা নেই”, “নিরাপদ” নয়।')}
            </p>
          )}
          {data.not_measured?.length > 0 && (
            <p role="note" className="mt-5 max-w-2xl text-sm leading-relaxed text-place-text">
              {say('Not measured here, so the real risk may be higher:', 'এখানে মাপা যায়নি, তাই আসল ঝুঁকি আরও বেশি হতে পারে:')} {data.not_measured.map((key: string) => (NOT_MEASURED[key] ? say(...NOT_MEASURED[key]) : key.replaceAll('_', ' '))).join(', ')}{say('.', '।')}
            </p>
          )}
          <div className="mt-7 grid gap-x-10 gap-y-5 sm:grid-cols-2">
            <Gauge
              name={say('Bare ground, a sign of filling', 'খোলা মাটি, ভরাটের লক্ষণ')}
              score={data.earth_fill_risk_score}
              note={
                <>
                  {signs(data.drivers?.latest_bare_fill_ha, data.corridor_bare_fill_ha)}
                  {data.ml_fill_prob_pct != null && say(`. The experimental AI gives ${data.ml_fill_prob_pct}% chance that water shrinks within about 12 months of ${longDate(data.latest_scan_date)}`, `। পরীক্ষামূলক এআই বলছে, ${longDate(data.latest_scan_date)}-এর প্রায় ১২ মাসের মধ্যে পানি কমার সম্ভাবনা ${data.ml_fill_prob_pct}%`)}
                </>
              }
            />
            <Gauge
              name={say('Plants such as water hyacinth', 'কচুরিপানার মতো উদ্ভিদ')}
              score={data.vegetation_choking_risk_score}
              note={
                <>
                  {signs(data.drivers?.latest_vegetation_blockage_ha, data.corridor_veg_blockage_ha)}
                  {data.ml_choke_prob_pct != null && say(`. The experimental AI gives ${data.ml_choke_prob_pct}% chance of more plants within about 12 months of ${longDate(data.latest_scan_date)}`, `। পরীক্ষামূলক এআই বলছে, ${longDate(data.latest_scan_date)}-এর প্রায় ১২ মাসের মধ্যে উদ্ভিদ বাড়ার সম্ভাবনা ${data.ml_choke_prob_pct}%`)}
                </>
              }
            />
          </div>
        </div>
      </div>

      {spots.length > 0 && (
        <div className="mt-14">
          <h4 className="text-lg font-bold text-foam">{say('Go and look here first', 'আগে এখানে গিয়ে দেখুন')}</h4>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-mist">{say('The strongest signs in the newest satellite check, anywhere in the watched area and not only on a canal. The ring marks the middle of the spot, not its size.', 'সবচেয়ে নতুন পর্যবেক্ষণের সবচেয়ে জোরালো লক্ষণগুলো, শুধু খালে নয়, পুরো এলাকার যেকোনো জায়গায়। বৃত্তটি জায়গার মাঝখান দেখায়, আকার নয়।')}</p>
          <ol className="mt-6 grid grid-cols-2 gap-x-4 gap-y-8 sm:gap-x-6 lg:grid-cols-4">
            {spots.map((h) => (
              <li key={`${h.rank} ${h.lat} ${h.lon}`}>
                <SpotFromAbove at={[h.lon, h.lat]} metres={1100} tall={0.72} colour={PLACE} label={say(`Satellite picture around place ${h.rank}`, `${h.rank} নম্বর জায়গার আশপাশের স্যাটেলাইট ছবি`)} />
                <p className="mt-3 text-[15px] font-bold leading-snug text-foam">
                  {h.rank}. {kind(h)}
                </p>
                <p className="mt-0.5 text-sm leading-relaxed text-mist">
                  {h.area_ha != null ? `${Number(h.area_ha).toFixed(1)} ha` : ''}
                  {h.area_katha != null && say(` (${Math.round(h.area_katha).toLocaleString('en-US')} katha)`, ` (${Math.round(h.area_katha).toLocaleString('en-US')} কাঠা)`)}, {strength(h.risk_score)}
                </p>
                <button type="button" onClick={() => showOnMap(h.lat, h.lon)} aria-label={say(`Show place ${h.rank} on the map`, `${h.rank} নম্বর জায়গা মানচিত্রে দেখুন`)} className="btn btn-sm btn-quiet mt-2.5">
                  <MapPin aria-hidden="true" className="h-3.5 w-3.5" />
                  {say('Show on map', 'মানচিত্রে দেখুন')}
                </button>
              </li>
            ))}
          </ol>
        </div>
      )}

      <SourceLine
        className="mt-10"
        source={say('Sentinel satellites, OpenStreetMap and JRC water maps', 'Sentinel স্যাটেলাইট, OpenStreetMap ও JRC পানির মানচিত্র')}
        dates={data.latest_scan_date && say(`Newest picture ${longDate(data.latest_scan_date)}`, `সবচেয়ে নতুন ছবি ${longDate(data.latest_scan_date)}`)}
        limits={say(
          'Signs in satellite pictures for people to check. They cannot tell unlawful filling from silt, seasonal fields or sandbars. Canals narrower than about 30 metres are too thin for these pictures.',
          'স্যাটেলাইট ছবির লক্ষণ, মানুষের যাচাইয়ের জন্য। অবৈধ ভরাটকে পলি, মৌসুমি জমি বা চর থেকে আলাদা করা যায় না। প্রায় ৩০ মিটারের চেয়ে সরু খাল এই ছবিতে ভালো বোঝা যায় না।',
        )}
      />

      <div className="mt-9">
        {!simple && <More title={say('If the past rate continues', 'আগের হারে চলতে থাকলে')} hint={say('Scenarios, not forecasts', 'সম্ভাব্য দৃশ্য, পূর্বাভাস নয়')}>
          <Scenarios data={data} />
        </More>}
        <More className={simple ? '' : '!border-t-0'} title={say('What these signs tell you, and how to use them', 'এই লক্ষণগুলো কী বলে, কীভাবে ব্যবহার করবেন')}>
          <CanalGuide />
        </More>
        {!simple && <More className="!border-t-0" title={say('How this was worked out', 'হিসাবটি কীভাবে করা হয়েছে')}>
          <Workings data={data} />
        </More>}
      </div>
    </div>
  );
}

const NOT_MEASURED: Record<string, [string, string]> = {
  buildings_and_roads: ['buildings and roads', 'ভবন ও রাস্তা'],
  long_water_history: ['water history since 1984', '১৯৮৪ সাল থেকে পানির ইতিহাস'],
  yearly_change: ['change over a full year', 'পুরো এক বছরের পরিবর্তন'],
  bare_ground: ['bare ground', 'খোলা মাটি'],
  plant_cover: ['plants on the water', 'পানিতে গাছপালা'],
  greenness: ['greenness', 'সবুজের পরিমাণ'],
};

/** A score from 0 to 100 on a scale with its quarters marked. */
function Gauge({ name, score, note }: { name: string; score: number; note: ReactNode }) {
  const s = Math.max(0, Math.min(100, Number(score) || 0));
  return (
    <div>
      <div className="flex items-baseline justify-between gap-4 text-sm">
        <span className="font-semibold text-foam">{name}</span>
        <span className="tabular shrink-0 text-mist">{say(`${Math.round(s)} of 100`, `১০০-র মধ্যে ${Math.round(s)}`)}</span>
      </div>
      <svg aria-hidden="true" viewBox="0 0 400 12" preserveAspectRatio="none" className="mt-2 h-3 w-full">
        <path d="M0 6H400" stroke="rgba(255,255,255,0.16)" strokeWidth="4" />
        {[0, 100, 200, 300, 400].map((x) => (
          <path key={x} d={`M${x} 0V12`} stroke="rgba(255,255,255,0.35)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        ))}
        {s > 0 && <path d={`M0 6H${Math.max(2, s * 4)}`} stroke={PLACE} strokeWidth="6" />}
      </svg>
      <p className="mt-1.5 text-xs leading-relaxed text-haze">{note}</p>
    </div>
  );
}

function Scenarios({ data }: { data: any }) {
  const list: any[] = data.projections ?? [];
  const years = data.estimated_years_to_25pct_loss;
  /** nothing to carry forward: the zeros of the server are missing knowledge */
  const unknown = data.narrowing_rate_ha_yr == null || !data.year_scale_pairs_used && !data.multiyr_sentinel2_dates && !Number(data.narrowing_rate_ha_yr);
  const notKnown = say('not known', 'জানা নেই');
  return (
    <div className="max-w-3xl text-sm leading-relaxed text-mist">
      <p>{say('This only carries the past loss forward. The ranges are a rough guide of about a third up or down and have not been tested.', 'এতে শুধু আগের কমার হার সামনে টানা হয়েছে। সীমাগুলো প্রায় এক-তৃতীয়াংশ কম-বেশির মোটামুটি ধারণা, পরীক্ষিত নয়।')}</p>
      <dl className="mt-4">
        {list.map((p) => (
          <div key={p.horizon} className="grid gap-x-6 gap-y-0.5 border-t border-hair py-3 sm:grid-cols-[9rem_9rem_minmax(0,1fr)] sm:items-baseline">
            <dt>{p.horizon === '6_months' ? say('In 6 months', '৬ মাসে') : p.horizon === '1_year' ? say('In 1 year', '১ বছরে') : p.label}</dt>
            <dd className="text-base font-bold text-foam">{unknown ? notKnown : Number(p.projected_loss_ha) === 0 ? say('no loss', 'কমবে না') : say(`${area(p.projected_loss_ha)} ha less`, `${area(p.projected_loss_ha)} হেক্টর কম`)}</dd>
            <dd>
              {!unknown && say(`rough range ${area(p.band_ha?.[0])} to ${area(p.band_ha?.[1])} ha`, `মোটামুটি সীমা ${area(p.band_ha?.[0])} থেকে ${area(p.band_ha?.[1])} হেক্টর`)}
              {Number(p.projected_loss_katha) > 0 && say(`, about ${Math.round(p.projected_loss_katha).toLocaleString('en-US')} katha`, `, প্রায় ${Math.round(p.projected_loss_katha).toLocaleString('en-US')} কাঠা`)}
            </dd>
          </div>
        ))}
        <div className="grid gap-x-6 gap-y-0.5 border-t border-hair py-3 sm:grid-cols-[9rem_9rem_minmax(0,1fr)] sm:items-baseline">
          <dt>{say('A quarter lost', 'চার ভাগের এক ভাগ কমতে')}</dt>
          <dd className="text-base font-bold text-foam">{years != null ? say(`in ${years} years`, `${years} বছর`) : unknown ? notKnown : say('not in sight', 'এখন দেখা যায় না')}</dd>
          <dd>
            {data.multiyr_sentinel2_dates
              ? say(`from ${data.multiyr_sentinel2_dates} Sentinel-2 pictures (${data.multiyr_sentinel2_span})`, `${data.multiyr_sentinel2_dates}টি Sentinel-2 ছবি থেকে (${data.multiyr_sentinel2_span})`)
              : say(`from ${data.analyses_used} satellite ${data.analyses_used === 1 ? 'check' : 'checks'}`, `${data.analyses_used}টি স্যাটেলাইট পর্যবেক্ষণ থেকে`)}
          </dd>
        </div>
      </dl>
      {unknown && <p className="mt-3">{say('There is no pair of pictures a year apart yet, so there is no past rate to carry forward. That is missing knowledge, not good news.', 'এক বছরের ব্যবধানের দুটি ছবি এখনো নেই, তাই সামনে টানার মতো আগের হার জানা নেই। এটি তথ্যের অভাব, ভালো খবর নয়।')}</p>}
    </div>
  );
}

/** The server's own account of the calculation. It is written in English only. */
function Workings({ data }: { data: any }) {
  const rows: Array<[string, string | null | undefined]> = [
    [say('In short', 'সংক্ষেপে'), data.plain_summary],
    [say('Speed of narrowing', 'সরু হওয়ার হার'), data.narrowing_rate_basis && `${data.narrowing_rate_ha_yr != null ? `${data.narrowing_rate_ha_yr} ha a year. ` : ''}${data.narrowing_rate_basis}`],
    [
      say('Signs of filling and plants', 'ভরাট ও উদ্ভিদের লক্ষণ'),
      data.change_signal_source && `${data.change_signal_source}${data.short_interval_pairs_excluded_from_rate ? `. ${data.short_interval_pairs_excluded_from_rate} pair(s) of pictures only months apart were not used for rates` : ''}`,
    ],
    [say('Limits', 'সীমাবদ্ধতা'), data.caveat],
  ];
  return (
    <div className="max-w-3xl text-sm leading-relaxed text-mist">
      {say('', 'এই ব্যাখ্যা সার্ভার থেকে শুধু ইংরেজিতে আসে।') && <p className="mb-3">{say('', 'এই ব্যাখ্যা সার্ভার থেকে শুধু ইংরেজিতে আসে।')}</p>}
      <dl>
        {rows.map(
          ([name, text]) =>
            text && (
              <div key={name} className="grid gap-x-6 gap-y-1 border-t border-hair py-3 sm:grid-cols-[11rem_minmax(0,1fr)]">
                <dt className="font-semibold text-foam">{name}</dt>
                <dd lang="en">{text}</dd>
              </div>
            ),
        )}
      </dl>
    </div>
  );
}
