import { MapPin } from 'lucide-react';
import { api } from '../../../api/client';
import { say } from '../../../i18n/localise';
import { useRemote } from '../../../state/useRemote';
import { useWorkspace } from '../../../state/Workspace';
import { dateRange } from '../../../utils/format';
import { Reading, SourceLine } from '../../ui/Data';
import { ListenButton } from '../../common/ListenButton';
import { roundPeople } from '../../map/peopleRange.ts';
import { Nothing, WhenReady } from '../../ui/Notes';
import { SpotFromAbove } from '../SpotFromAbove';
import { count } from './words';

/** land that became water: blue everywhere in the app, red is the other way round */
const CUT = '#38b6ff';
const ha = (n: number) => (n >= 100 ? Math.round(n).toLocaleString('en-US') : Number(n).toFixed(1));

/** Where water took land between the two newest satellite pictures: the total, and the five largest places. */
export function BankCuts({ placeId }: { placeId: string }) {
  const { goTo } = useWorkspace();
  const cuts = useRemote<any>(`bank cuts ${placeId}`, () => api.getErosion2D(placeId));
  return (
    <div>
      <h3 className="max-w-2xl text-[22px] font-extrabold leading-snug tracking-[-0.01em] text-foam">{say('Where land has turned into water', 'কোথায় মাটি পানি হয়ে গেছে')}</h3>
      <div className="mt-5">
        <WhenReady of={cuts} waiting={say('Finding where the bank moved…', 'তীর কোথায় সরেছে খোঁজা হচ্ছে…')}>
          {(data) =>
            data.status === 'available' ? (
              <Found data={data} />
            ) : (
              <Nothing title={data.status === 'needs_analysis' ? say('No satellite check of this place yet', 'এই এলাকার কোনো স্যাটেলাইট পর্যবেক্ষণ এখনো নেই') : say('The bank cuts could not be worked out here', 'এখানে তীর ভাঙার হিসাব করা যায়নি')}>
                {data.status === 'needs_analysis' && say('A check compares two satellite pictures. Start one first; the places that became water then appear here.', 'পর্যবেক্ষণে দুটি স্যাটেলাইট ছবি তুলনা করা হয়। আগে একটি শুরু করুন; তারপর পানি হয়ে যাওয়া জায়গা এখানে দেখা যাবে।')}
                {data.status === 'needs_analysis' && (
                  <button type="button" onClick={() => goTo('review')} className="btn btn-sm btn-quiet mt-3 block">
                    {say('Go to satellite checks', 'স্যাটেলাইট পর্যবেক্ষণে যান')}
                  </button>
                )}
              </Nothing>
            )
          }
        </WhenReady>
      </div>
    </div>
  );
}

function Found({ data }: { data: any }) {
  const { showOnMap } = useWorkspace();
  const bends: any[] = data.top_cutting_bends ?? [];
  const shapeOf = (rank: number) => data.geojson?.features?.find((f: any) => f.properties?.rank === rank)?.geometry ?? null;
  const months = Math.max(1, Math.round(Number(data.span_years) * 12));
  // two pictures only: the river may have stood higher in the later one, so the server gives no speed
  const noSpeed = Boolean(data.two_pictures_only) || bends.every((b) => b.retreat_rate_m_yr == null);
  const short = !noSpeed && Number(data.span_years) < 0.75;
  /** null: the server has no building data. 0: it looked and found none. */
  const counted = bends.some((b) => b.buildings_at_risk != null || b.residents_at_risk != null);
  const homesKnown = bends.some((b) => b.buildings_at_risk || b.residents_at_risk || b.schools_at_risk || b.hospitals_at_risk);
  const [first, ...rest] = bends;
  const picture = (b: any) => say(`Satellite picture of place ${b.rank}; the marked part became water`, `${b.rank} নম্বর জায়গার স্যাটেলাইট ছবি; চিহ্নিত অংশ পানি হয়ে গেছে`);

  const facts = (b: any) => (
    <>
      {b.retreat_rate_m_yr != null && <span className="block">
        {say(`about ${Math.round(b.retreat_rate_m_yr)} m a year at this pace`, `এই গতিতে বছরে প্রায় ${Math.round(b.retreat_rate_m_yr)} মিটার`)}
      </span>}
      {Boolean(b.buildings_at_risk || b.residents_at_risk || b.schools_at_risk || b.hospitals_at_risk) && (
        <span className="block">
          {say(`Within 150 m: ${count(b.buildings_at_risk, 'building')}, about ${count(roundPeople(Number(b.residents_at_risk ?? 0)), 'person', 'people')}, ${count(b.schools_at_risk, 'school')}, ${count(b.hospitals_at_risk, 'clinic')}`, `১৫০ মিটারের মধ্যে: ${b.buildings_at_risk}টি ভবন, প্রায় ${roundPeople(Number(b.residents_at_risk ?? 0))} জন মানুষ, ${b.schools_at_risk}টি স্কুল, ${b.hospitals_at_risk}টি ক্লিনিক`)}
        </span>
      )}
    </>
  );
  const onMap = (b: any) => (
    <button type="button" onClick={() => showOnMap(b.lat, b.lon, undefined, undefined, shapeOf(b.rank))} aria-label={say(`Show place ${b.rank} on the map`, `${b.rank} নম্বর জায়গা মানচিত্রে দেখুন`)} className="btn btn-sm btn-quiet mt-3">
      <MapPin aria-hidden="true" className="h-3.5 w-3.5" />
      {say('Show on map', 'মানচিত্রে দেখুন')}
    </button>
  );

  return (
    <div>
      <div className="flex flex-wrap gap-x-14 gap-y-6">
        <Reading size="large" mark="gain" label={say('Land that became water', 'মাটি থেকে পানি')} value={ha(data.total_eroded_ha)} unit="ha" />
        <Reading size="large" mark="loss" label={say('Water that became land', 'পানি থেকে মাটি')} value={ha(data.total_accreted_ha)} unit="ha" />
      </div>
      <p className="mt-5 max-w-3xl text-[15px] leading-relaxed text-mist">
        {data.period && <strong className="text-foam">{dateRange(data.period[0], data.period[1])}. </strong>}
        {data.bend_cuts_found > 0
          ? say(`${data.bend_cuts_found} separate places lost half a hectare or more. `, `আধা হেক্টর বা তার বেশি কমেছে এমন আলাদা জায়গা ${data.bend_cuts_found}টি। `)
          : say('No single place lost half a hectare or more. ', 'কোনো একটি জায়গায় আধা হেক্টর বা তার বেশি কমেনি। ')}
        {first && say('Look at each picture: some lie on the bank, others may only be wet fields. ', 'প্রতিটি ছবি দেখুন: কিছু জায়গা নদীর তীরে, অন্যগুলো শুধু ডোবা জমিও হতে পারে। ')}
        {data.two_pictures_only
          ? say('This compares only two pictures: some of it may be higher river water, not erosion.', 'মাত্র দুটি ছবির তুলনা: এর কিছুটা ভাঙন নয়, নদীর পানি বাড়াও হতে পারে।')
          : data.season
          ? say('Both pictures are from the same season, so the river stood at a similar height.', 'দুটি ছবিই একই মৌসুমের, তাই নদীর পানির উচ্চতা কাছাকাছি ছিল।')
          : say('The river may have stood higher or lower on one of the two days, so part of this can be water that only rose or fell.', 'দুই দিনের একদিন নদীর পানি বেশি বা কম থাকতে পারে, তাই এর কিছুটা শুধু পানি ওঠা-নামার ফল হতে পারে।')}
      </p>
      <ListenButton
        className="mt-4"
        about={say('land that became water', 'মাটি থেকে পানি')}
        text={`${data.period ? `${dateRange(data.period[0], data.period[1])}${say('.', '।')} ` : ''}${say(
          `About ${ha(data.total_eroded_ha)} hectares of land became water. ${data.two_pictures_only ? 'Some of it may be higher river water, not erosion. ' : ''}About ${ha(data.total_accreted_ha)} hectares of water became land. Check on the ground.`,
          `প্রায় ${ha(data.total_eroded_ha)} হেক্টর মাটি থেকে পানি হয়েছে। ${data.two_pictures_only ? 'এর কিছুটা ভাঙন নয়, নদীর পানি বাড়াও হতে পারে। ' : ''}প্রায় ${ha(data.total_accreted_ha)} হেক্টর পানি থেকে মাটি হয়েছে। মাঠে যাচাই করুন।`,
        )}`}
      />

      {first && (
        <ol className="mt-9 grid gap-x-10 gap-y-10 lg:grid-cols-12">
          <li className="lg:col-span-7">
            <SpotFromAbove at={[first.lon, first.lat]} outline={shapeOf(first.rank)} tall={0.86} label={picture(first)} colour={CUT} />
            <div className="mt-4 flex flex-wrap items-start justify-between gap-x-8 gap-y-1">
              <div>
                <p className="text-lg font-bold text-foam">{say(`1. The largest: ${ha(first.eroded_ha)} ha`, `১. সবচেয়ে বড়: ${ha(first.eroded_ha)} হেক্টর`)}</p>
                <p className="mt-0.5 text-sm leading-relaxed text-mist">{facts(first)}</p>
              </div>
              {onMap(first)}
            </div>
          </li>
          {rest.length > 0 && (
            <li className="lg:col-span-5">
              <ol className="grid gap-y-6" start={2}>
                {rest.map((b) => (
                  <li key={b.rank} className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)] gap-5 border-t border-hair pt-6 first:border-t-0 first:pt-0 max-lg:first:border-t max-lg:first:pt-6 sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)] lg:grid-cols-[minmax(0,8rem)_minmax(0,1fr)] xl:grid-cols-[minmax(0,11rem)_minmax(0,1fr)]">
                    <SpotFromAbove at={[b.lon, b.lat]} outline={shapeOf(b.rank)} tall={0.75} label={picture(b)} colour={CUT} />
                    <div className="min-w-0">
                      <p className="font-bold text-foam">
                        {b.rank}. {ha(b.eroded_ha)} ha
                      </p>
                      <p className="mt-0.5 text-sm leading-relaxed text-mist">{facts(b)}</p>
                      {onMap(b)}
                    </div>
                  </li>
                ))}
              </ol>
            </li>
          )}
        </ol>
      )}
      {short && first && (
        <p className="mt-7 max-w-3xl border-l-2 border-place py-1 pl-4 text-sm leading-relaxed text-mist">
          {say(`The speeds are scaled up from only ${months} months. Rivers cut in bursts, so do not read them as what will happen in a year.`, `গতিগুলো মাত্র ${months} মাসের হিসাব থেকে বছরে টেনে বলা। নদী থেমে থেমে ভাঙে, তাই এক বছরে ঠিক এমনই হবে ধরে নেবেন না।`)}
        </p>
      )}
      {!homesKnown && first && <p className="mt-4 max-w-3xl text-sm leading-relaxed text-mist">{!counted ? say('This server has no building data for these places, so homes were not counted. That does not mean nobody lives there.', 'এই সার্ভারে এসব জায়গার ভবনের তথ্য নেই, তাই ঘরবাড়ি গোনা যায়নি। এর মানে সেখানে কেউ থাকেন না, তা নয়।') : say('No homes were counted within 150 m of these places. The building data can be incomplete, so that does not mean nobody lives there.', 'এই জায়গাগুলোর ১৫০ মিটারের মধ্যে কোনো ঘরবাড়ি গোনা হয়নি। ভবনের তথ্য অসম্পূর্ণ হতে পারে, তাই এর মানে সেখানে কেউ থাকেন না, তা নয়।')}</p>}
      <SourceLine
        className="mt-6"
        source={say('Sentinel satellites, compared by HydroLens', 'Sentinel স্যাটেলাইট, HydroLens-এর তুলনা')}
        dates={data.period && dateRange(data.period[0], data.period[1])}
        unit={say('1 ha is 10,000 square metres', '১ হেক্টর মানে ১০,০০০ বর্গমিটার')}
        limits={say(
          'These are signs in satellite pictures for people to check, not proof. Wet mud, flooded fields and shadows can look like water. The background picture is newer than the comparison, so the bank in it can already look different.',
          'এগুলো স্যাটেলাইট ছবির লক্ষণ, মানুষের যাচাইয়ের জন্য; প্রমাণ নয়। ভেজা কাদা, ডোবা জমি ও ছায়া পানির মতো দেখাতে পারে। পেছনের ছবিটি তুলনার চেয়ে নতুন, তাই তাতে তীর অন্য রকম দেখাতে পারে।',
        )}
      />
    </div>
  );
}
