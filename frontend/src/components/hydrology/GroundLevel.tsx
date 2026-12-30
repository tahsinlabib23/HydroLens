import { Download } from 'lucide-react';
import { api } from '../../api/client';
import { say } from '../../i18n/localise';
import { useWorkspace } from '../../state/Workspace';
import { useRemote } from '../../state/useRemote';
import { longDate } from '../../utils/format';
import { SourceLine } from '../ui/Data';
import { Nothing, WhenReady } from '../ui/Notes';
import { GroundCut } from './ground/GroundCut';
import { HeightRuler, type Elevation } from './ground/HeightRuler';
import { heightScale } from './ground/heights.ts';
import { loadHeights } from './ground/loadHeights';
import { Soil } from './ground/Soil';
import { Level } from './Level';
import { More } from './More';
import { useSeen } from './useWidth';

/** The middle of the cut: how high the ground lies, and what it is made of. */
export function GroundLevel() {
  const { activeRegionId, activeRegion } = useWorkspace();
  const terrain = useRemote<any>(activeRegionId && `terrain ${activeRegionId}`, () => api.getTerrain(activeRegionId!));
  const soil = useRemote<any>(activeRegionId && `soil ${activeRegionId}`, () => api.getSoil(activeRegionId!));
  return (
    <Level id="ground" title={say('The ground', 'মাটি')} lead={say('In the delta a metre or two decides which land goes under water first. Here is how high the ground lies, and what it is made of.', 'বদ্বীপে এক-দুই মিটারের পার্থক্যেই ঠিক হয় কোন জমি আগে ডোবে। এখানে দেখুন মাটি কত উঁচু, আর কী দিয়ে তৈরি।')}>
      <WhenReady of={terrain} waiting={say('Loading the heights…', 'উচ্চতার তথ্য আনা হচ্ছে…')}>
        {(data) =>
          data.status === 'available' && data.elevation ? (
            <Heights key={activeRegionId} placeId={activeRegionId!} placeName={activeRegion?.label ?? ''} data={data} />
          ) : (
            <Nothing title={say('No height map for this place on this server', 'এই এলাকার উচ্চতার মানচিত্র এই সার্ভারে নেই')}>{say('The operator of the server can load it from Copernicus.', 'সার্ভারের পরিচালক Copernicus থেকে এটি আনতে পারেন।')}</Nothing>
          )
        }
      </WhenReady>
      <div className="mt-16 border-t border-line pt-10 sm:mt-20">
        <WhenReady of={soil} waiting={say('Loading the soil map…', 'মাটির মানচিত্র আনা হচ্ছে…')}>
          {(data) => <Soil data={data} />}
        </WhenReady>
      </div>
      {activeRegionId && (
        <More key={activeRegionId} className="mt-14" title={say('More about the ground: files and long-wave radar', 'মাটি নিয়ে আরও: ফাইল ও দীর্ঘ তরঙ্গের রাডার')}>
          <GroundFiles placeId={activeRegionId} terrain={terrain.data} failed={terrain.state === 'error'} />
        </More>
      )}
    </Level>
  );
}

function Heights({ placeId, placeName, data }: { placeId: string; placeName: string; data: any }) {
  const elevation: Elevation = data.elevation;
  const scale = heightScale(elevation.minimum_m, elevation.maximum_m);
  const [box, seen] = useSeen<HTMLDivElement>();
  const ground = useRemote(seen ? `heights ${placeId}` : null, () => loadHeights(placeId));
  const aspect = ground.data ? ground.data.grid.width / ground.data.grid.height : 1.28;
  // keeps the room of the map free, so that the page below does not jump when it arrives
  const waiting = ground.data === null && (ground.state === 'idle' || ground.state === 'loading');
  return (
    <div ref={box}>
      <p className="max-w-[24em] text-balance text-[clamp(22px,2.3vw,30px)] font-bold leading-[1.22] tracking-[-0.015em] text-foam">
        {say(`Half of this place lies lower than ${elevation.median_m.toFixed(1)} m above sea level`, `এই এলাকার অর্ধেক সমুদ্রপৃষ্ঠ থেকে ${elevation.median_m.toFixed(1)} মিটারের কম উঁচু`)}
      </p>
      <p className="mt-3 max-w-xl text-sm leading-relaxed text-mist">
        {say(
          `Leave out the lowest and the highest tenth, and ${elevation.p90_minus_p10_relief_m.toFixed(1)} m lie between low and high ground.`,
          `সবচেয়ে নিচু ও সবচেয়ে উঁচু দশ ভাগের এক ভাগ বাদ দিলে নিচু আর উঁচু জমির পার্থক্য ${elevation.p90_minus_p10_relief_m.toFixed(1)} মিটার।`,
        )}
      </p>
      <div className="mt-8 grid gap-x-14 gap-y-10 lg:grid-cols-[minmax(0,1fr)_250px]">
        {/* a nearly square place gets a narrower map, so that map and cut fit on one screen */}
        <div className="w-full" style={{ maxWidth: Math.round(600 * aspect), aspectRatio: waiting ? '1 / 1' : undefined }}>
          <WhenReady of={ground} waiting={say('Drawing the height map…', 'উচ্চতার মানচিত্র আঁকা হচ্ছে…')}>
            {(picture) => <GroundCut ground={picture} scale={scale} placeName={placeName} />}
          </WhenReady>
        </div>
        <HeightRuler elevation={elevation} scale={scale} colours={ground.data?.colours ?? [elevation.p10_m, elevation.p90_m]} />
      </div>
      <SourceLine
        className="mt-6"
        source={say('Copernicus height map (GLO-30)', 'Copernicus উচ্চতার মানচিত্র (GLO-30)')}
        href="https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM"
        dates={say('measured 2010 to 2015', '২০১০ থেকে ২০১৫ সালে মাপা')}
        unit={say(`metres above sea level, squares of ${data.resolution_m} m`, `সমুদ্রপৃষ্ঠ থেকে মিটার, ${data.resolution_m} মিটারের ঘর`)}
        limits={say(
          'The satellite measured the top of what stands there, so trees and houses count as high ground. Chars and banks have moved since then. Narrow canals and embankments are too small for it. It does not show where floodwater would go and does not replace a survey.',
          'স্যাটেলাইট সবচেয়ে ওপরের তল মেপেছে, তাই গাছ ও ঘরবাড়িও উঁচু জমি হিসেবে ধরা পড়ে। এরপর চর ও তীর সরে গেছে। সরু খাল ও বাঁধ এতে ধরা পড়ে না। বন্যার পানি কোন দিকে যাবে, তা এটি দেখায় না, জরিপের বিকল্পও নয়।',
        )}
      />
    </div>
  );
}

function GroundFiles({ placeId, terrain, failed }: { placeId: string; terrain: any; failed: boolean }) {
  const nisar = useRemote<any>(`nisar ${placeId}`, () => api.getNisar(placeId));
  const available = nisar.data && Object.values(nisar.data.layers ?? {}).some(Boolean);
  return (
    <div className="grid gap-x-14 gap-y-9 lg:grid-cols-2">
      <section>
        <h4 className="text-lg font-bold tracking-[-0.01em] text-foam">{say('The height map as a file', 'উচ্চতার মানচিত্রের ফাইল')}</h4>
        {terrain?.download_url ? (
          <>
            <p className="mt-2 text-sm leading-relaxed text-mist">{say('For map programs such as QGIS. One value in metres for every 30 m.', 'QGIS-এর মতো মানচিত্রের সফটওয়্যারের জন্য। প্রতি ৩০ মিটারে একটি মান, মিটারে।')}</p>
            <a href={api.fileUrl.terrainRaster(placeId)} download className="btn btn-sm btn-quiet mt-4">
              <Download aria-hidden="true" className="h-4 w-4" />
              {say('Download (GeoTIFF)', 'ডাউনলোড (GeoTIFF)')}
            </a>
            <p className="mt-4 text-xs leading-relaxed text-haze">{terrain.attribution}</p>
            <p className="mt-1.5 text-xs leading-relaxed text-haze">{terrain.liability_notice}</p>
          </>
        ) : (
          <p className="mt-2 text-sm text-mist">{failed ? say('The heights could not be loaded, so the file is not offered now.', 'উচ্চতার তথ্য আনা যায়নি, তাই ফাইলটি এখন দেওয়া যাচ্ছে না।') : say('Not on this server.', 'এই সার্ভারে নেই।')}</p>
        )}
      </section>
      <section>
        <h4 className="text-lg font-bold tracking-[-0.01em] text-foam">{say('Long-wave radar (NISAR)', 'দীর্ঘ তরঙ্গের রাডার (NISAR)')}</h4>
        <div className="mt-2 text-sm leading-relaxed text-mist">
          <WhenReady of={nisar}>
            {() =>
              available ? (
                <p>
                  {say(`This server has a radar picture of ${longDate(nisar.data.acquisition_datetime_utc)}. It can see through leaves, but HydroLens draws no conclusions from it.`, `এই সার্ভারে ${longDate(nisar.data.acquisition_datetime_utc)} তারিখের রাডার ছবি আছে। এটি পাতার ভেতর দিয়ে দেখতে পারে, তবে HydroLens এ থেকে কোনো সিদ্ধান্ত নেয় না।`)}
                </p>
              ) : (
                <p>{say('No picture of this place is on this server yet. NISAR is a new NASA and ISRO satellite whose radar can see through leaves.', 'এই এলাকার ছবি এই সার্ভারে এখনো নেই। NISAR হলো NASA ও ISRO-র নতুন স্যাটেলাইট, যার রাডার পাতার ভেতর দিয়ে দেখতে পারে।')}</p>
              )
            }
          </WhenReady>
        </div>
      </section>
    </div>
  );
}
