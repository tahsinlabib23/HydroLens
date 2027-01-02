import { useState } from 'react';
import { MapPin } from 'lucide-react';
import { api } from '../../../api/client';
import { say } from '../../../i18n/localise';
import { useRemote } from '../../../state/useRemote';
import { useWorkspace } from '../../../state/Workspace';
import { dateRange, featureInsidePoint } from '../../../utils/format';
import { cardFor } from '../../map/featureCards';
import { Reading, SourceLine } from '../../ui/Data';
import { Nothing, WhenReady } from '../../ui/Notes';
import { SpotFromAbove } from '../SpotFromAbove';

const PLACE = '#f5a623';
const FIRST = 3;
const STEP = 6;

/** Ponds and wetlands that held water most of one year and hardly any in the next. */
export function PondLoss({ placeId }: { placeId: string }) {
  const { pondLoss } = useWorkspace();
  const shared = pondLoss?.meta?.site === placeId ? pondLoss : null;
  const own = useRemote<any>(shared ? null : `pond loss ${placeId}`, () => api.getPondLoss(placeId));
  return (
    <div>
      <h3 className="max-w-2xl text-[22px] font-extrabold leading-snug tracking-[-0.01em] text-foam">{say('Ponds and wetlands that lost water', 'পানি হারানো পুকুর ও জলাভূমি')}</h3>
      <div className="mt-5">
        {shared ? <Ponds data={shared} /> : <WhenReady of={own}>{(data) => <Ponds data={data} />}</WhenReady>}
      </div>
    </div>
  );
}

function Ponds({ data }: { data: any }) {
  const { showOnMap, showLayer, simple } = useWorkspace();
  const [shown, setShown] = useState(FIRST);
  const all: any[] = data.features ?? [];
  if (data.meta?.status === 'not_built') {
    return (
      <Nothing title={say('This list has not been made for this place yet', 'এই এলাকার জন্য তালিকাটি এখনো তৈরি হয়নি')}>
        {say('It compares a whole year of satellite pictures with the year before, pond by pond. Whoever runs this server can start it. Until then, nothing here means “not looked at”, not “nothing lost”.', 'এতে প্রতিটি পুকুরের এক বছরের স্যাটেলাইট ছবি আগের বছরের সঙ্গে মেলানো হয়। সার্ভারের দায়িত্বে যিনি আছেন, তিনি এটি চালু করতে পারেন। ততদিন এখানে কিছু না থাকা মানে “দেখা হয়নি”, “কিছু হারায়নি” নয়।')}
      </Nothing>
    );
  }
  if (!all.length) {
    return <Nothing title={say('No pond or wetland was marked here', 'এখানে কোনো পুকুর বা জলাভূমি চিহ্নিত হয়নি')}>{say('Ponds smaller than 0.3 hectares are too small to judge from these pictures.', '০.৩ হেক্টরের ছোট পুকুর এই ছবি থেকে বোঝা যায় না।')}</Nothing>;
  }
  const back = all.filter((f) => f.properties?.recheck_status === 'water_back').length;
  // where the water came back the warning is no longer open: those stand last and are not counted
  const open = all.filter((f) => f.properties?.recheck_status !== 'water_back');
  const strong = open.filter((f) => f.properties?.tier === 'strong').length;
  const tiered = all.some((f) => f.properties?.tier);
  const hectares = open.reduce((sum, f) => sum + (Number(f.properties?.area_m2) || 0), 0) / 10_000;
  // strong signs first, spots where the water came back last
  const order = (f: any) => (f.properties?.recheck_status === 'water_back' ? 2 : f.properties?.tier === 'possible' ? 1 : 0);
  const sorted = [...all].sort((a, b) => order(a) - order(b));
  const { before, after } = all[0].properties ?? {};
  /** the file holds only the largest places; the server says how many there were */
  const found = Number(data.meta?.spots_found) || all.length;
  return (
    <div>
      <div className="flex flex-wrap gap-x-14 gap-y-6">
        <Reading size="large" mark="place" label={say('Places to check', 'যাচাইয়ের জায়গা')} value={open.length} note={tiered && say(`${strong} with a strong sign`, `${strong}টির লক্ষণ জোরালো`)} />
        <Reading size="large" label={say('Together', 'মোট আয়তন')} value={hectares.toFixed(1)} unit="ha" note={back > 0 && say(`without ${back} more where water came back`, `আরও ${back}টিতে আবার পানি এসেছে, সেগুলো বাদে`)} />
      </div>
      {found > all.length && (
        <p className="mt-4 text-sm leading-relaxed text-mist">{say(`${found} places were found here. This list and the area above hold ${all.length} of them.`, `এখানে মোট ${found}টি জায়গা পাওয়া গেছে। এই তালিকা ও উপরের আয়তনে আছে ${all.length}টি।`)}</p>
      )}
      <ol className="mt-9">
        {sorted.slice(0, shown).map((f, i) => {
          const at = featureInsidePoint(f);
          const card = cardFor('pond-loss', f.properties, { collection: data, simple });
          if (!at || !card) return null;
          return (
            <li key={i} className="grid gap-x-8 gap-y-4 border-t border-hair py-6 sm:grid-cols-[minmax(0,17rem)_minmax(0,1fr)]">
              <SpotFromAbove at={[at.lng, at.lat]} outline={f.geometry} tall={0.7} colour={PLACE} label={say(`Satellite picture of place ${i + 1}`, `${i + 1} নম্বর জায়গার স্যাটেলাইট ছবি`)} />
              <div>
                <p className="text-[15px] leading-relaxed text-foam">
                  <strong>{i + 1}.</strong> {card.text}
                </p>
                <dl className="mt-3 text-sm leading-relaxed">
                  {card.facts.map(([name, value]) => (
                    <div key={name} className="grid gap-x-5 py-0.5 md:grid-cols-[11rem_minmax(0,1fr)]">
                      <dt className="text-haze">{name}</dt>
                      <dd className="text-mist">{value}</dd>
                    </div>
                  ))}
                </dl>
                <button type="button" onClick={() => {
                    showLayer('pond-loss', true);
                    showOnMap(at.lat, at.lng, undefined, undefined, f.geometry);
                  }} aria-label={say(`Show place ${i + 1} on the map`, `${i + 1} নম্বর জায়গা মানচিত্রে দেখুন`)} className="btn btn-sm btn-quiet mt-3">
                  <MapPin aria-hidden="true" className="h-3.5 w-3.5" />
                  {say('Show on map', 'মানচিত্রে দেখুন')}
                </button>
              </div>
            </li>
          );
        })}
      </ol>
      {sorted.length > shown && (
        <button type="button" onClick={() => setShown(shown + STEP)} className="btn btn-quiet">
          {say(`Show more (${sorted.length - shown} left)`, `আরও দেখান (বাকি ${sorted.length - shown}টি)`)}
        </button>
      )}
      <SourceLine
        className="mt-6"
        source={say('Sentinel-2 and Sentinel-1 satellites', 'Sentinel-2 ও Sentinel-1 স্যাটেলাইট')}
        dates={before && after && dateRange(before, after)}
        limits={cardFor('pond-loss', all[0].properties ?? {}, { collection: data, simple })?.caution}
      />
    </div>
  );
}
