import { useMemo, useState } from 'react';
import { api } from '../../api/client';
import { say } from '../../i18n/localise';
import { useRemote } from '../../state/useRemote';
import { useWorkspace } from '../../state/Workspace';
import { longDate } from '../../utils/format';
import { boundsOf } from '../review/placeView.ts';
import { Reading, SourceLine } from '../ui/Data';
import { Nothing, Problem, Waiting, WhenReady } from '../ui/Notes';
import { Level } from './Level';
import { More } from './More';
import { BlockedCanal } from './surface/BlockedCanal';
import { PastWater } from './surface/PastWater';
import { WaterIndex } from './surface/WaterIndex';
import { WaterPlan } from './surface/WaterPlan';
import { waterwaysOf } from './surface/waterways';
import { nameOf } from './surface/words';

type Bbox = [number, number, number, number];

/** The water that lies here: rivers, canals and wetlands as they are mapped, and what hangs together. */
export function SurfaceLevel() {
  const { activeRegionId, activeModule } = useWorkspace();
  return (
    <Level
      id="surface"
      title={say('Rivers, canals and past water', 'নদী, খাল ও আগের পানি')}
      lead={
        activeModule === 'canalwatch'
          ? say('The canals and rivers mapped here, how long they are, and which of them depend on each other.', 'এখানে মানচিত্রে থাকা খাল ও নদী, কোনটি কত লম্বা, আর কোনটি কার উপর নির্ভর করে।')
          : say('The rivers and side channels mapped here, each with its real course and length.', 'এখানে মানচিত্রে থাকা নদী ও শাখা নদী, প্রতিটির আসল গতিপথ ও দৈর্ঘ্যসহ।')
      }
    >
      {activeRegionId && <Waterways key={activeRegionId} placeId={activeRegionId} canals={activeModule === 'canalwatch'} />}
    </Level>
  );
}

function Waterways({ placeId, canals }: { placeId: string; canals: boolean }) {
  const { drawings, activeRegion } = useWorkspace();
  const summary = useRemote<any>(`waterways ${placeId}`, () => api.getOsmWaterwaysSummary(placeId));
  const lines = useRemote<any>(`waterway lines ${placeId}`, () => api.getOsmWaterwaysGeoJson(placeId));
  const wetlands = useRemote<any>(`wetlands ${placeId}`, () => api.getOsmWetlandsGeoJson(placeId));
  const found = useMemo(() => waterwaysOf(lines.data), [lines.data]);
  // the river places keep the blocked-canal test folded away, unless the user has just chosen a spot for it
  const [testOpen] = useState(() => !!drawings.scenario.coord);

  return (
    <>
      <WhenReady of={summary} waiting={say('Looking up the rivers and canals…', 'নদী ও খাল খোঁজা হচ্ছে…')}>
        {(said) => {
          // a place that a visitor scanned has no summary of its own, but the lines of the country map reach it too
          const own = said.status === 'available';
          const all = [...found.named, ...found.unnamed];
          const info = own ? said : { status: 'available', feature_count: all.reduce((n, w) => n + w.pieces, 0), mapped_length_km: all.reduce((sum, w) => sum + w.metres, 0) / 1000, whole: true };
          if (!own && (lines.state === 'loading' || lines.state === 'idle')) return <Waiting>{say('Looking up the rivers and canals…', 'নদী ও খাল খোঁজা হচ্ছে…')}</Waiting>;
          if (!own && lines.state === 'error') return <Problem message={lines.message} onRetry={lines.reload} />;
          const bbox = (own ? said.aoi_bbox_wgs84 : boundsOf(activeRegion?.geometry_json)) as Bbox | undefined;
          if (info.status !== 'available' || !info.feature_count) {
            return (
              <Nothing title={say('No river or canal is mapped here yet', 'এখানে মানচিত্রে এখনো কোনো নদী বা খাল নেই')}>
                {say('The list comes from OpenStreetMap, which volunteers draw. An empty list does not mean there is no water.', 'তালিকাটি OpenStreetMap থেকে আসে, যা স্বেচ্ছাসেবীরা আঁকেন। তালিকা খালি মানে পানি নেই, তা নয়।')}
              </Nothing>
            );
          }
          const facts = <Facts info={info} wetlands={wetlands.data} across={canals} />;
          const nameless = !!lines.data && !found.named.length;
          const blocked = own && lines.data && bbox && <BlockedCanal placeId={placeId} bbox={bbox} collection={lines.data} wetlands={wetlands.data} />;
          const index = (
            <div>
              <h3 className="text-[22px] font-extrabold leading-snug tracking-[-0.01em] text-foam">{nameless ? say('No waterway here has a name yet', 'এখানকার কোনো জলপথের নাম এখনো নেই') : say('Every named waterway, at one scale', 'নাম আছে এমন সব জলপথ, একই মাপে')}</h3>
              <p className="mt-2 max-w-xl text-[15px] leading-relaxed text-mist">{nameless ? say('OpenStreetMap shows their course but nobody has added the names.', 'OpenStreetMap-এ এদের গতিপথ আছে, কিন্তু কেউ নাম যোগ করেননি।') : say('Each line is the real course inside the watched area, turned level so that you can compare them.', 'প্রতিটি রেখা এই এলাকার ভেতরের আসল গতিপথ, তুলনার সুবিধায় আড়াআড়ি ঘোরানো।')}</p>
              <div className="mt-4">
                <WhenReady of={lines}>{() => <WaterIndex named={found.named} unnamed={found.unnamed} />}</WhenReady>
              </div>
            </div>
          );
          return (
            <>
              {canals ? (
                <>
                  {own ? (
                    <WhenReady of={lines}>{() => blocked}</WhenReady>
                  ) : (
                    bbox && <WaterPlan bbox={bbox} collection={lines.data} wetlands={wetlands.data} label={say('The area from above, with its mapped rivers and canals', 'উপর থেকে এলাকাটি, মানচিত্রে থাকা নদী ও খালসহ')} />
                  )}
                  <div className="mt-12 border-t border-line pt-8">{facts}</div>
                  <div className="mt-16 border-t border-line pt-12">{index}</div>
                </>
              ) : (
                <>
                  <div className="grid items-start gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,8fr)_minmax(0,4fr)]">
                    {bbox && <WaterPlan bbox={bbox} collection={lines.data} wetlands={wetlands.data} label={say('The watched area from above, with its mapped rivers', 'উপর থেকে এলাকাটি, মানচিত্রে থাকা নদীসহ')} />}
                    {facts}
                  </div>
                  <div className="mt-16">{index}</div>
                </>
              )}
              <div className="mt-14">
                {!canals &&
                  own &&
                  lines.data &&
                  (testOpen ? (
                    <div className="border-t border-line pb-12 pt-10">{blocked}</div>
                  ) : (
                    <More title={say('What if a channel here were blocked?', 'এখানে কোনো জলপথ আটকে গেলে কী হবে?')} hint={say('Test on the map whether water could still get around.', 'মানচিত্রে দেখুন, পানি অন্য পথে যেতে পারে কি না।')}>
                      {blocked}
                    </More>
                  ))}
                <More className={!canals && own && lines.data && !testOpen ? '!border-t-0' : ''} title={say('How often has there been water at each spot?', 'কোন জায়গায় কত ঘন ঘন পানি ছিল?')} hint={say('Satellite history from 1984 to 2024', '১৯৮৪ থেকে ২০২৪ পর্যন্ত স্যাটেলাইটের ইতিহাস')}>
                  <PastWater placeId={placeId} />
                </More>
              </div>
            </>
          );
        }}
      </WhenReady>
    </>
  );
}

/** The numbers behind the picture: a column beside it, or in a row below it (`across`). */
function Facts({ info, wetlands, across }: { info: any; wetlands: any; across: boolean }) {
  const parts = info.topology?.connected_components;
  const spots: any[] = wetlands?.features ?? [];
  return (
    <div className={across ? 'grid gap-x-12 gap-y-7 md:grid-cols-2 lg:grid-cols-[minmax(0,4fr)_minmax(0,4fr)_minmax(0,5fr)]' : 'space-y-6'}>
      <div>
        <Reading size="large" label={say('Mapped rivers and canals', 'মানচিত্রে থাকা নদী ও খাল')} value={Number(info.mapped_length_km).toFixed(1)} unit="km" />
        <p className="mt-3 max-w-md text-[15px] leading-relaxed text-mist">
          {say(`${info.feature_count} ${info.feature_count === 1 ? 'stretch' : 'stretches'} ${info.whole ? 'in and around this area' : 'inside the watched area'}`, `${info.whole ? 'এলাকা ও আশপাশে' : 'এলাকার ভেতরে'} ${info.feature_count}টি অংশ`)}
          {parts != null && (parts === 1 ? say(', all connected with each other.', ', সবগুলো একে অন্যের সঙ্গে যুক্ত।') : say(`, in ${parts} groups that are not connected with each other on the map.`, `, যা মানচিত্রে ${parts}টি আলাদা দলে ভাগ।`))}
        </p>
      </div>
      {spots.length > 0 && (
        <ul className="border-t border-hair">
          {spots.map((f, i) => {
            const p = f.properties ?? {};
            const name = p.name || p.name_en ? nameOf({ name: p.name || p.name_en, nameEn: p.name_en || '' }) : say('Wetland without a name', 'নামহীন জলাভূমি');
            return (
              <li key={p.osm_id ?? i} className="flex items-baseline justify-between gap-4 border-b border-hair py-3 text-[15px]">
                <span className="font-semibold text-foam">{name}</span>
                {p.area_km2 != null && <span className="tabular shrink-0 text-mist">{(Number(p.area_km2) * 100).toFixed(p.area_km2 < 0.1 ? 1 : 0)} ha</span>}
              </li>
            );
          })}
        </ul>
      )}
      <div className={across && !spots.length ? 'lg:col-span-2' : 'md:max-lg:col-span-2'}>
        <div className="border-l-2 border-place py-1 pl-4 text-sm leading-relaxed text-mist">
          <strong className="block text-foam">{say('This list is not complete', 'এই তালিকা সম্পূর্ণ নয়')}</strong>
          {say('Volunteers draw this map. A canal or drain that you know may be missing, and one that is drawn may have dried up or been moved.', 'স্বেচ্ছাসেবীরা এই মানচিত্র আঁকেন। আপনার চেনা খাল বা নালা এতে না-ও থাকতে পারে, আবার আঁকা খাল শুকিয়ে গিয়ে বা সরে গিয়ে থাকতে পারে।')}
        </div>
        <SourceLine
          className="mt-5"
          source={say('OpenStreetMap contributors', 'OpenStreetMap-এর অবদানকারীরা')}
          href="https://www.openstreetmap.org/copyright"
          dates={info.source_replication_timestamp ? say(`Map of ${longDate(info.source_replication_timestamp)}`, `${longDate(info.source_replication_timestamp)}-এর মানচিত্র`) : undefined}
          limits={say(
            `${info.whole ? 'Lengths can include parts outside this area.' : 'Lengths count only what lies inside the watched rectangle, which is approximate.'} The lines say nothing about how wide or deep the water is, or in which direction it flows. They are not an official register of canals or land.`,
            `${info.whole ? 'দৈর্ঘ্যে এলাকার বাইরের অংশও থাকতে পারে।' : 'দৈর্ঘ্যে শুধু পর্যবেক্ষণের চারকোনা এলাকার ভেতরের অংশ ধরা হয়েছে, যার সীমা আনুমানিক।'} পানি কত চওড়া বা গভীর, কোন দিকে যায়, রেখায় তা বোঝা যায় না। এটি খাল বা জমির সরকারি তালিকা নয়।`,
          )}
        />
      </div>
    </div>
  );
}
