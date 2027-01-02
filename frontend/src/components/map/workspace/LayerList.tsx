import { useRef, useState, type ReactNode } from 'react';
import { Info } from 'lucide-react';
import { say } from '../../../i18n/localise';
import { useWorkspace } from '../../../state/Workspace';
import type { LayerKey } from '../../../types/canalwatch';
import { strongPondWarnings } from '../../../utils/format';
import { SIMPLE_LAYERS } from '../../../utils/viewMode';
import { Choice } from '../../ui/Choice';
import { layerCatalog, type LayerEntry } from '../layerCatalog';
import type { MapGround, MapStatus } from '../mapTypes';
import { ChangeLegend, useChangeLegend } from './LayerChips';
import { LegendMark } from './LegendMark';
import { VisitFirst } from './VisitFirst';

export interface LayerListProps {
  ground: MapGround;
  onGround: (ground: MapGround) => void;
  status: MapStatus | null;
  weakPonds: boolean;
  onWeakPonds: (shown: boolean) => void;
  /** a spot was asked for: on phones the list lies over the map */
  onShown?: () => void;
}

/** Every layer of the open module, in groups, each with its marks, what it shows and what it cannot tell. */
export function LayerList({ ground, onGround, status, weakPonds, onWeakPonds, onShown }: LayerListProps) {
  const work = useWorkspace();
  const legend = useChangeLegend(Boolean(status?.riverSeen));
  const groups: Array<{ id: LayerEntry['group']; name: string }> = [
    { id: 'change', name: say('What changed', 'কী বদলেছে') },
    { id: 'water', name: say('Rivers, canals and wetlands', 'নদী, খাল ও জলাভূমি') },
    { id: 'risk', name: say('Forecasts and past erosion', 'পূর্বাভাস ও আগের ভাঙন') },
    { id: 'people', name: say('Places and reports', 'জায়গা ও রিপোর্ট') },
    { id: 'lines', name: say('Borders', 'সীমানা') },
  ];
  // a layer of the other module is listed while it is on; once listed it stays, or switching it off would take its switch away
  const listed = useRef(new Set<LayerKey>());
  const layers = layerCatalog(work).filter((layer) => (layer.modules.includes(work.activeModule) || work.visibleLayers[layer.key] || listed.current.has(layer.key)) && (!work.simple || SIMPLE_LAYERS.includes(layer.key)));
  for (const layer of layers) listed.current.add(layer.key);
  const ponds = strongPondWarnings(work.pondLoss);
  // where the water came back the warning is no longer open
  const backAmong = (weak: boolean) => (work.pondLoss?.features ?? []).filter((f: any) => f.properties?.recheck_status === 'water_back' && (f.properties?.tier === 'possible') === weak).length;
  const strongOpen = ponds.strong - backAmong(false);
  return (
    <div>
      {status?.hasStreets && status.hasSatellite && (
        <Choice
          label={say('Ground of the map', 'মানচিত্রের পটভূমি')}
          size="small"
          value={ground}
          onChange={onGround}
          options={[
            { value: 'satellite', label: say('Satellite', 'স্যাটেলাইট') },
            { value: 'chart', label: say('Street chart', 'রাস্তার মানচিত্র') },
          ]}
          className="mb-4"
        />
      )}
      {legend.length > 0 && (
        <section className="mb-5">
          <h3 className="mb-2 text-2xs font-semibold text-haze">{say('On the map now', 'এখন মানচিত্রে')}</h3>
          <ChangeLegend rows={legend} className="!text-xs" />
        </section>
      )}
      {groups.map((group) => {
        const inside = layers.filter((layer) => layer.group === group.id);
        if (!inside.length) return null;
        return (
          <section key={group.id} className="mt-5 first:mt-0">
            <h3 className="border-b border-line pb-1.5 text-2xs font-semibold text-haze">{group.name}</h3>
            <ul className="divide-y divide-white/[0.07]">
              {inside.map((layer) => (
                <LayerRow key={layer.key} layer={layer}>
                  {layer.key === 'bank-risk' && <VisitFirst onShown={onShown} />}
                  {layer.key === 'pond-loss' && ponds.weaker > 0 && (
                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-mist">
                      <span>
                        {strongOpen > 0
                          ? say(`Strong pond warnings: ${strongOpen}`, `পুকুরের জোরালো সতর্কতা: ${strongOpen}টি`)
                          : say('No strong pond warnings here', 'এখানে পুকুরের জোরালো সতর্কতা নেই')}
                      </span>
                      <button type="button" aria-pressed={weakPonds} onClick={() => onWeakPonds(!weakPonds)} className="btn btn-sm btn-quiet">
                        {weakPonds
                          ? say(`Hide ${ponds.weaker} weaker`, `দুর্বল ${ponds.weaker}টি লুকান`)
                          : say(`Show ${ponds.weaker} weaker`, `দুর্বল ${ponds.weaker}টি দেখান`)}
                      </button>
                    </div>
                  )}
                </LayerRow>
              ))}
            </ul>
          </section>
        );
      })}
      {work.simple && (
        <div className="mt-5 border-t border-line pt-4">
          <p className="text-xs leading-relaxed text-mist">{say('Trial layers and technical ones are hidden in the simple view.', 'সহজ ভিউতে পরীক্ষামূলক ও কারিগরি স্তরগুলো লুকানো থাকে।')}</p>
          <button type="button" onClick={() => work.setSimple(false)} className="btn btn-sm btn-quiet mt-2.5">
            {say('Show all layers', 'সব স্তর দেখান')}
          </button>
        </div>
      )}
      <p className="mt-5 border-t border-line pt-3 text-xs leading-relaxed text-haze">
        {say('Lines and borders on this map are for finding your way. They are not legal land boundaries.', 'এই মানচিত্রের রেখা ও সীমানা শুধু জায়গা চেনার জন্য। এগুলো জমির আইনি সীমানা নয়।')}
      </p>
    </div>
  );
}

function LayerRow({ layer, children }: { layer: LayerEntry; children?: ReactNode }) {
  const { visibleLayers, toggleLayer } = useWorkspace();
  const on = visibleLayers[layer.key];
  const [about, setAbout] = useState(false);
  const note = useNote(layer.key, on);
  return (
    <li className="py-1.5">
      <div className="flex items-center gap-1">
      <button type="button" role="switch" aria-checked={on} onClick={() => toggleLayer(layer.key)} className="group flex min-h-[40px] min-w-0 flex-1 items-center gap-3 rounded-lg text-left">
        <LegendMark colour={layer.legend[0]?.colour || '#f4f8f7'} mark={layer.legend[0]?.mark || 'outline'} />
        <span className={`min-w-0 flex-1 text-sm font-semibold leading-snug transition-colors ${on ? 'text-foam' : 'text-mist group-hover:text-foam'}`}>{layer.name}</span>
        <span aria-hidden="true" className={`relative h-5 w-9 shrink-0 rounded-full transition-colors duration-300 ease-river ${on ? 'bg-accent' : 'bg-white/20'}`}>
          <span className={`absolute top-[3px] h-3.5 w-3.5 rounded-full bg-white transition-[left] duration-300 ease-river ${on ? 'left-[19px]' : 'left-[3px]'}`} />
        </span>
      </button>
        <button
          type="button"
          aria-expanded={about}
          onClick={() => setAbout((a) => !a)}
          aria-label={say(`About this layer: ${layer.name}`, `এই স্তর সম্পর্কে: ${layer.name}`)}
          title={say('About this layer', 'এই স্তর সম্পর্কে')}
          className={`-mr-2 grid h-10 w-9 shrink-0 place-items-center rounded-lg transition-colors hover:text-foam ${about ? 'text-accent-text' : 'text-haze'}`}
        >
          <Info className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      {on && layer.legend.length > 1 && (
        <ul className="mb-1.5 mt-0.5 space-y-1.5 pl-[34px] text-xs text-mist">
          {layer.legend.map((row) => (
            <li key={row.label} className="flex items-start gap-2.5">
              <span className="mt-0.5">
                <LegendMark colour={row.colour} mark={row.mark} />
              </span>
              <span>{row.label}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="pl-[34px]">
        {note && (
          <p role="status" className="mb-1.5 text-xs leading-relaxed text-place-text">
            {note}
          </p>
        )}
        {on && layer.now.length > 0 && <p className="mb-1.5 text-xs leading-relaxed text-mist">{layer.now.join(' ')}</p>}
        {on && children}
        {about && (
          <div className="swap-in mb-2 mt-1 space-y-2 text-xs leading-relaxed text-mist">
            <p>{layer.about}</p>
            {layer.limits && <p>{layer.limits}</p>}
            {layer.source && (
              <p className="text-haze">
                {say('Source', 'উৎস')}: {layer.source}
              </p>
            )}
          </div>
        )}
      </div>
    </li>
  );
}

/** Why a layer that is switched on may still show nothing. */
function useNote(key: LayerKey, on: boolean): string | null {
  const { layerState, mlGeoJson, mapViewMode, selectedAnalysisId, checksState, shapesState } = useWorkspace();
  if (!on) return null;
  const ofCheck = ['water-loss', 'new-water', 'detail', 'high-vv', 'ml-prob'].includes(key);
  if (ofCheck && mapViewMode === 'bangladesh') return say('Open a place to see it.', 'দেখতে একটি এলাকা খুলুন।');
  if (ofCheck && !selectedAnalysisId && checksState === 'ready') return say('This place has no satellite check yet.', 'এই এলাকার এখনো কোনো স্যাটেলাইট পর্যবেক্ষণ নেই।');
  if (key === 'ml-prob' && !mlGeoJson) return say('Appears after you start the AI look in the place file.', 'এলাকার তথ্য থেকে এআই যাচাই চালু করলে দেখা যাবে।');
  const ofShapes = ofCheck && key !== 'ml-prob' && selectedAnalysisId;
  if (ofShapes && (shapesState === 'error' || shapesState === 'missing')) return say('The marked areas of this check could not be loaded.', 'এই পর্যবেক্ষণের চিহ্নিত জায়গা আনা যায়নি।');
  switch (ofShapes ? shapesState : layerState[key]) {
    case 'loading':
      return say('Loading…', 'আনা হচ্ছে…');
    case 'missing':
      return say('Not available on this server.', 'এই সার্ভারে এটি নেই।');
    case 'error':
      return say('Could not be loaded. Switch it off and on to try again.', 'আনা যায়নি। বন্ধ করে আবার চালু করলে নতুন করে চেষ্টা হবে।');
    default:
      return null;
  }
}
