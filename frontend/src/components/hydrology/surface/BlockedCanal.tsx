import { useCallback, useEffect, useRef, useState } from 'react';
import { MapPin, X } from 'lucide-react';
import { api } from '../../../api/client';
import { say } from '../../../i18n/localise';
import type { LngLat } from '../../../state/useMapDrawing.ts';
import { useWorkspace } from '../../../state/Workspace';
import { Nothing, Problem, Waiting } from '../../ui/Notes';
import { useBringBack } from '../useBringBack';
import { agrees, cutOffPart, leavesArea } from './waterways';
import { WaterPlan } from './WaterPlan';
import { distance, kindName, nameOf } from './words';

type Bbox = [number, number, number, number];

/** Less than this many metres cut off is the tip of a line, not a canal that loses its way out. */
const SHORT_END = 100;

/**
 * "What if this canal were blocked?" The spot is chosen on the picture here or on the big map; the server then takes the
 * nearest piece of canal out of the mapped network and says whether the rest still hangs together.
 */
export function BlockedCanal({ placeId, bbox, collection, wetlands }: { placeId: string; bbox: Bbox; collection: any; wetlands?: any }) {
  const { drawings, setScenario, startDrawing } = useWorkspace();
  const { coord, result } = drawings.scenario;
  const [error, setError] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  const top = useRef<HTMLDivElement>(null);

  // back from the big map with a spot: bring this tool into view again
  useBringBack(top, !!coord && !result);

  // the picture shows a little more than the watched area, and the server knows only that area
  const outside = !!coord && (coord[0] < bbox[0] || coord[0] > bbox[2] || coord[1] < bbox[1] || coord[1] > bbox[3]);

  useEffect(() => {
    if (!coord || result || outside) return;
    let dropped = false;
    setError(null);
    api.runOsmConnectivityScenario(placeId, coord[0], coord[1]).then(
      (answer) => !dropped && setScenario(coord, answer),
      (e) => !dropped && setError(e?.message || say('The test did not work.', 'পরীক্ষাটি করা যায়নি।')),
    );
    return () => {
      dropped = true;
    };
  }, [placeId, coord, result, outside, setScenario, tries]);

  const choose = useCallback(
    (spot: LngLat) => {
      setError(null);
      setScenario(spot);
    },
    [setScenario],
  );
  const clear = () => {
    setError(null);
    setScenario(null);
  };

  const piece = result?.status === 'available' ? result.nearest_mapped_segment?.coordinates_wgs84 : null;
  const split = !!result?.connectivity_change?.network_split;
  const mine = split && piece ? cutOffPart(collection, piece) : null;
  // drawn only when our own count of the cut-off part is the server's too
  const cut = mine && agrees(mine.points, result.connectivity_change.resulting_endpoint_side_node_counts) ? mine : null;

  return (
    <div ref={top} className="scroll-mt-24">
      <h3 className="max-w-2xl text-[22px] font-extrabold leading-snug tracking-[-0.01em] text-foam">{say('What if a canal here were blocked?', 'এখানে কোনো খাল আটকে গেলে কী হবে?')}</h3>
      <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-mist">
        {say('Press any canal in the picture. HydroLens then closes it at that spot and checks on the map whether water could still get around.', 'ছবিতে যেকোনো খালে চাপ দিন। HydroLens ধরে নেবে খালটি সেখানে বন্ধ, আর মানচিত্রে দেখবে পানি অন্য পথে যেতে পারে কি না।')}
      </p>
      <div className="mt-6 grid gap-x-10 gap-y-7 lg:grid-cols-[minmax(0,8fr)_minmax(0,5fr)]">
        <WaterPlan bbox={bbox} collection={collection} wetlands={wetlands} label={say('The watched area from above, with its mapped rivers and canals', 'উপর থেকে এলাকাটি, মানচিত্রে থাকা নদী ও খালসহ')} onPick={choose} coord={coord} piece={piece} cut={cut?.lines} />
        <div className="flex flex-col gap-6">
          <div aria-live="polite">
            {error ? (
              <Problem message={error} onRetry={() => setTries((n) => n + 1)} />
            ) : !coord ? (
              <p className="border-l-2 border-place py-1 pl-4 text-[15px] leading-relaxed text-foam">{say('No spot chosen yet. Press a canal in the picture, or choose it on the big map.', 'এখনো জায়গা বাছা হয়নি। ছবিতে একটি খালে চাপ দিন, বা বড় মানচিত্রে বাছুন।')}</p>
            ) : outside ? (
              <Nothing title={say('This spot is outside the watched area', 'জায়গাটি পর্যবেক্ষণের এলাকার বাইরে')}>{say('Choose a canal inside the dotted frame.', 'বিন্দু দেওয়া সীমার ভেতরে একটি খাল বাছুন।')}</Nothing>
            ) : !result ? (
              <Waiting>{say('Testing the blocked canal…', 'আটকানো খাল পরীক্ষা হচ্ছে…')}</Waiting>
            ) : (
              <Outcome result={result} name={nameNear(collection, result.nearest_mapped_segment)} metres={cut?.metres ?? null} goesOn={!!cut && leavesArea(cut.lines, bbox)} />
            )}
          </div>
          <div className="flex flex-wrap gap-2.5">
            <button type="button" onClick={() => startDrawing('osm-scenario')} className="btn btn-quiet">
              <MapPin aria-hidden="true" className="h-4 w-4" />
              {say('Choose on the big map', 'বড় মানচিত্রে বাছুন')}
            </button>
            {coord && (
              <button type="button" onClick={clear} className="btn btn-text">
                <X aria-hidden="true" className="h-4 w-4" />
                {say('Clear', 'মুছুন')}
              </button>
            )}
          </div>
          <p className="text-xs leading-relaxed text-haze">
            {say(
              'This is a calculation on the map, not a flood model and not a real blockage. It knows nothing about the direction, depth or amount of water. Canals that are missing from the map are missing here too.',
              'এটি মানচিত্রের হিসাব, বন্যার মডেল বা আসল বাধা নয়। পানি কোন দিকে যায়, কত গভীর বা কত পানি, তা এতে নেই। মানচিত্রে যে খাল নেই, এখানেও তা নেই।',
            )}
          </p>
        </div>
      </div>
    </div>
  );
}

/** The server sends the name in one language only; the lines on the page know both. */
function nameNear(collection: any, nearest: any): string {
  if (!nearest?.name) return nearest?.waterway ? kindName(nearest.waterway) : say('Unnamed canal', 'নামহীন খাল');
  const same = collection?.features?.find((f: any) => f.properties?.name === nearest.name && f.properties?.name_en);
  return nameOf({ name: nearest.name, nameEn: same?.properties.name_en ?? '' });
}

function Outcome({ result, name, metres, goesOn }: { result: any; name: string; metres: number | null; goesOn: boolean }) {
  const nearest = result.nearest_mapped_segment;
  if (result.status !== 'available') {
    return (
      <div>
        <p className="text-lg font-bold leading-snug text-foam">{say('No mapped canal at this spot', 'এই জায়গায় মানচিত্রে কোনো খাল নেই')}</p>
        <p className="mt-2 text-[15px] leading-relaxed text-mist">
          {nearest?.snap_distance_m != null
            ? say(`The nearest one, ${name}, is ${Math.round(nearest.snap_distance_m)} m away. Choose a spot within ${result.max_snap_distance_m ?? 100} m of a canal.`, `সবচেয়ে কাছের ${name} এখান থেকে ${Math.round(nearest.snap_distance_m)} মিটার দূরে। খালের ${result.max_snap_distance_m ?? 100} মিটারের মধ্যে একটি জায়গা বাছুন।`)
            : say('Choose a spot closer to a canal.', 'খালের আরও কাছে একটি জায়গা বাছুন।')}
        </p>
      </div>
    );
  }
  const split = result.connectivity_change?.network_split;
  const groups = result.network_after?.connected_components;
  return (
    <div>
      <p className="text-sm font-semibold text-mist">{say(`Tested: ${name}`, `পরীক্ষা করা হয়েছে: ${name}`)}</p>
      {split ? (
        <>
          <p className="mt-1.5 text-xl font-extrabold leading-snug tracking-[-0.01em] text-foam">
            {metres !== null
              ? say(`${distance(metres)} of mapped waterways would be cut off from the rest`, `মানচিত্রের ${distance(metres)} জলপথ বাকিগুলো থেকে আলাদা হয়ে যাবে`)
              : say('Part of the canals would be cut off from the rest', 'খালের একটি অংশ বাকিগুলো থেকে আলাদা হয়ে যাবে')}
          </p>
          <p className="mt-2 text-[15px] leading-relaxed text-mist">
            {metres !== null && say('It is drawn in orange. ', 'কমলা রঙে সেটি আঁকা আছে। ')}
            {metres !== null && metres < SHORT_END
              ? say('That is only a short end, so on the map blocking this spot changes little.', 'এটি শুধু একটি ছোট মাথা, তাই মানচিত্রে এই জায়গা আটকালে তেমন কিছু বদলায় না।')
              : goesOn
                ? say('Inside the watched area the map shows no other way around this spot. But this stretch runs on beyond the edge of the area, where the water may find another way.', 'এলাকার ভেতরে মানচিত্রে এই জায়গার পাশ দিয়ে আর কোনো পথ নেই। তবে এই অংশ এলাকার সীমা ছাড়িয়ে গেছে, সেখানে পানি অন্য পথ পেতে পারে।')
                : say('The map shows no other way around this spot, so rain water from there could be trapped. Look at this stretch first when canals are cleaned.', 'মানচিত্রে এই জায়গার পাশ দিয়ে আর কোনো পথ নেই, তাই সেখানকার বৃষ্টির পানি আটকে যেতে পারে। খাল পরিষ্কারের সময় এই অংশ আগে দেখুন।')}
          </p>
        </>
      ) : (
        <>
          <p className="mt-1.5 text-xl font-extrabold leading-snug tracking-[-0.01em] text-foam">{say('On the map, water still has another way round', 'মানচিত্রে পানির অন্য পথ থাকে')}</p>
          <p className="mt-2 text-[15px] leading-relaxed text-mist">{say('Blocking this one spot does not separate the canals from each other.', 'শুধু এই জায়গা আটকালে খালগুলো একে অন্যের থেকে আলাদা হয় না।')}</p>
        </>
      )}
      {groups != null && <p className="mt-2 text-xs text-haze">{say(`Groups of connected waterways on the map: ${result.network_before?.connected_components ?? '–'} before, ${groups} after.`, `মানচিত্রে যুক্ত জলপথের দল: আগে ${result.network_before?.connected_components ?? '–'}টি, পরে ${groups}টি।`)}</p>}
    </div>
  );
}
