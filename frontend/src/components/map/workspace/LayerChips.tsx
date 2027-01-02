import { Layers, SplitSquareHorizontal } from 'lucide-react';
import { say } from '../../../i18n/localise';
import { useWorkspace } from '../../../state/Workspace';
import type { LayerKey } from '../../../types/canalwatch';
import { checkLegend, layerCatalog, MAP_COLOURS, type LayerEntry } from '../layerCatalog';
import type { LegendRow } from '../mapTypes';
import { LegendMark } from './LegendMark';

/** Both directions of change are switched together here; the full list has them one by one. */
export function useChangeFlags() {
  const { visibleLayers, showLayer } = useWorkspace();
  const on = visibleLayers['water-loss'] || visibleLayers['new-water'];
  const toggle = () => {
    showLayer('water-loss', !on);
    showLayer('new-water', !on);
  };
  return { on, toggle };
}

/** What the change colours on the map mean, for the check that is open. */
export function useChangeLegend(riverSeen: boolean): LegendRow[] {
  const { visibleLayers, mapViewMode, selectedAnalysisId, mlResult } = useWorkspace();
  if (mapViewMode === 'bangladesh' || !selectedAnalysisId) return [];
  const [water, notCompared] = checkLegend();
  const changes = layerCatalog()
    .filter((layer) => visibleLayers[layer.key] && (layer.key === 'water-loss' || layer.key === 'new-water' || (layer.key === 'ml-prob' && mlResult)))
    .flatMap((layer) => layer.legend);
  // `riverSeen`: the map has the river of the later picture (its file can be missing)
  return [...changes, ...(riverSeen ? [water] : []), notCompared];
}

/** The forecast layers that are drawn, each with its levels: with the list closed nothing else tells what their colours mean. */
function useForecastLegend(): LayerEntry[] {
  const work = useWorkspace();
  const shapes: Partial<Record<LayerKey, any>> = {
    'bank-risk': work.bankRisk,
    'erosion-probability': work.erosionProb,
    'real-erosion': work.realErosion,
    'cegis-2026': work.cegis2026,
    'cegis-hotspots': work.cegisHotspots,
    'canal-fill-risk': work.canalFillForecast?.forward_risk_hotspots_geojson,
    'pond-loss': work.pondLoss,
  };
  return layerCatalog(work).filter((layer) => work.visibleLayers[layer.key] && shapes[layer.key]?.features?.length > 0);
}

/** The layers people switch most, the way to the before/after screen, and the door to all other layers. */
export function LayerChips({ allOpen, onAll, riverSeen }: { allOpen: boolean; onAll: () => void; riverSeen: boolean }) {
  const { visibleLayers, toggleLayer, goTo } = useWorkspace();
  const changes = useChangeFlags();
  const legend = useChangeLegend(riverSeen);
  const forecasts = useForecastLegend();
  const chip = (on: boolean) =>
    `flex min-h-[37px] w-full items-center gap-3 rounded-[10px] px-3.5 text-left text-[13px] font-bold transition duration-300 ease-river -outline-offset-2 ${
      on ? 'bg-white/[0.11] text-foam' : 'text-foam/60 hover:bg-white/5 hover:text-foam'
    }`;
  const dot = (on: boolean, colour: string) => (
    <span aria-hidden="true" className="h-[9px] w-[9px] shrink-0 rounded-[3px] border-[1.5px] transition-colors" style={{ borderColor: colour, background: on ? colour : 'transparent' }} />
  );
  return (
    <div role="group" aria-label={say('Show on the map', 'মানচিত্রে দেখান')} className="glass flex min-h-0 w-[208px] flex-col rounded-[16px] p-1.5">
      <div className="shrink-0 space-y-0.5">
        <button type="button" aria-pressed={changes.on} onClick={changes.toggle} className={chip(changes.on)}>
          {dot(changes.on, MAP_COLOURS.loss)}
          {say('Change flags', 'বদলের চিহ্ন')}
        </button>
        <button type="button" aria-pressed={visibleLayers.flow} onClick={() => toggleLayer('flow')} className={chip(visibleLayers.flow)}>
          {dot(visibleLayers.flow, '#00a9b7')}
          {say('Flow', 'স্রোত')}
        </button>
        <button type="button" aria-pressed={visibleLayers.places} onClick={() => toggleLayer('places')} className={chip(visibleLayers.places)}>
          {dot(visibleLayers.places, MAP_COLOURS.place)}
          {say('Places', 'জায়গা')}
        </button>
        <button type="button" onClick={() => goTo('compare')} className={chip(false)}>
          <SplitSquareHorizontal className="-ml-1 h-4 w-4 shrink-0" aria-hidden="true" />
          {say('Before / After', 'আগে / পরে')}
        </button>
        <button type="button" aria-expanded={allOpen} aria-controls="all-layers" onClick={onAll} className={chip(allOpen)}>
          <Layers className="-ml-1 h-4 w-4 shrink-0" aria-hidden="true" />
          {say('All layers', 'সব স্তর')}
        </button>
      </div>
      {(legend.length > 0 || forecasts.length > 0) && (
        <div className="mt-1.5 min-h-0 overflow-y-auto overscroll-contain border-t border-line px-2.5 pb-1.5 pt-2.5">
          {forecasts.map((layer) => (
            <section key={layer.key} aria-label={layer.name} className="mb-2.5">
              {layer.legend.length > 1 && <h3 className="mb-1.5 text-2xs font-bold leading-4 text-foam">{layer.name}</h3>}
              <ChangeLegend rows={layer.legend} />
            </section>
          ))}
          {legend.length > 0 && <ChangeLegend rows={legend} />}
        </div>
      )}
    </div>
  );
}

export function ChangeLegend({ rows, className = '' }: { rows: LegendRow[]; className?: string }) {
  return (
    <ul aria-label={say('What the marks mean', 'চিহ্নগুলোর মানে')} className={`space-y-1.5 text-2xs font-medium text-mist ${className}`}>
      {rows.map((row) => (
        <li key={row.label} className="flex items-start gap-2.5 leading-4">
          <LegendMark colour={row.colour} mark={row.mark} />
          <span>{row.label}</span>
        </li>
      ))}
    </ul>
  );
}
