import { useMemo, useState } from 'react';
import { ArrowUpDown, Crosshair, LineChart } from 'lucide-react';
import type { ModuleId } from '../../types/canalwatch';
import { featureBboxCenter, liveFeatureRole } from '../../utils/format';
import { UI_TEXT, type UiLang } from '../../utils/i18n';

interface HotspotRow {
  rank: number;
  featureIndex: number;
  cls: string;
  areaHa: number | null;
  areaDecimal: number | null;
  areaKatha: number | null;
  lat: number;
  lng: number;
  sortKey: number;
}

interface HotspotQueueTableProps {
  geojson: GeoJSON.FeatureCollection | null;
  analysisId: string | null;
  activeModule: ModuleId;
  lang: UiLang;
  onZoomToCandidate: (lat: number, lng: number) => void;
  onPlotSpectral: (analysisId: string, featureIndex: number) => void;
}

export function HotspotQueueTable({
  geojson,
  analysisId,
  activeModule,
  lang,
  onZoomToCandidate,
  onPlotSpectral,
}: HotspotQueueTableProps) {
  const [sortDesc, setSortDesc] = useState(true);
  const [filterKind, setFilterKind] = useState<'all' | 'loss' | 'gain'>('loss');
  const t = UI_TEXT[lang];

  const rows = useMemo<HotspotRow[]>(() => {
    if (!geojson?.features?.length) return [];
    const list = geojson.features
      .map((feature, idx) => {
        if (liveFeatureRole(feature) !== 'candidate_parent') return null;
        const props = (feature.properties || {}) as Record<string, any>;
        const cls = String(props.class || '');
        if (filterKind === 'loss' && cls !== 'possible_water_to_land_change') return null;
        if (filterKind === 'gain' && cls !== 'possible_new_water_extent') return null;
        const center = featureBboxCenter(feature);
        if (!center) return null;
        const areaM2 = Number.isFinite(Number(props.area_m2))
          ? Number(props.area_m2)
          : Number.isFinite(Number(props.area_hectares))
          ? Number(props.area_hectares) * 10000
          : null;
        const areaHa = areaM2 != null ? areaM2 / 10000 : null;
        const areaDecimal = areaM2 != null ? areaM2 / 40.47 : null;
        const areaKatha = areaM2 != null ? areaM2 / 66.9 : null;
        return {
          rank: 0,
          featureIndex: idx,
          cls,
          areaHa,
          areaDecimal,
          areaKatha,
          lat: center.lat,
          lng: center.lng,
          sortKey: areaHa ?? center.bboxAreaDeg2,
        };
      })
      .filter(Boolean) as HotspotRow[];

    list.sort((a, b) => (sortDesc ? b.sortKey - a.sortKey : a.sortKey - b.sortKey));
    return list.slice(0, 12).map((row, i) => ({ ...row, rank: i + 1 }));
  }, [geojson, sortDesc, filterKind]);

  if (!geojson?.features?.length) return null;

  const canalMode = activeModule === 'canalwatch';

  return (
    <div className="bg-white border border-emerald-950/10 rounded-2xl shadow-sm overflow-hidden">
      <div className="px-4 py-3 border-b border-emerald-950/10 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-extrabold text-slate-900">{t.hotspotQueueTitle}</h3>
          <p className="text-xs text-slate-500">{t.hotspotQueueSub}</p>
        </div>
        <div className="flex items-center gap-1.5">
          {(['loss', 'gain', 'all'] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setFilterKind(k)}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition ${
                filterKind === k
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {k === 'loss' ? (canalMode ? 'Suspected Fill' : 'Lost Water') : k === 'gain' ? 'New Water' : 'All'}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setSortDesc((s) => !s)}
            className="px-2.5 py-1 rounded-lg text-xs font-semibold border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 inline-flex items-center gap-1"
            title="Toggle sort order by area"
          >
            <ArrowUpDown className="w-3.5 h-3.5" />
            {sortDesc ? 'Largest' : 'Smallest'}
          </button>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-slate-500 border-b border-slate-200/80">
            <tr>
              <th className="py-2.5 px-4 font-bold">#</th>
              <th className="py-2.5 px-3 font-bold">What Changed</th>
              <th className="py-2.5 px-3 font-bold">Size (Hectares)</th>
              <th className="py-2.5 px-3 font-bold">Local Land Size (Dec / Katha)</th>
              <th className="py-2.5 px-3 font-bold">GPS Location</th>
              <th className="py-2.5 px-4 font-bold text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((row) => {
              const isLoss = row.cls === 'possible_water_to_land_change';
              return (
                <tr key={row.featureIndex} className="hover:bg-brand-50/50 transition">
                  <td className="py-2.5 px-4 font-extrabold text-slate-900">#{row.rank}</td>
                  <td className="py-2.5 px-3">
                    <span
                      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-bold ${
                        isLoss ? 'bg-red-50 text-red-700' : 'bg-cyan-50 text-cyan-700'
                      }`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${isLoss ? 'bg-red-600' : 'bg-cyan-600'}`} />
                      {isLoss
                        ? canalMode
                          ? 'Suspected fill'
                          : 'Exposed char'
                        : canalMode
                        ? 'New water'
                        : 'Bank cut / water'}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 font-bold text-slate-900 tabular-nums">
                    {row.areaHa != null ? `${row.areaHa >= 10 ? row.areaHa.toFixed(1) : row.areaHa.toFixed(2)} ha` : '—'}
                  </td>
                  <td className="py-2.5 px-3 text-slate-600 tabular-nums">
                    {row.areaDecimal != null
                      ? `${row.areaDecimal.toFixed(0)} dec · ${row.areaKatha?.toFixed(0)} katha`
                      : '—'}
                  </td>
                  <td className="py-2.5 px-3 font-mono text-[11px] text-slate-500">
                    {row.lat.toFixed(4)}°N, {row.lng.toFixed(4)}°E
                  </td>
                  <td className="py-2.5 px-4 text-right space-x-1.5 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => onZoomToCandidate(row.lat, row.lng)}
                      className="px-2.5 py-1 rounded-lg border border-brand-600/30 bg-brand-50 text-brand-700 font-semibold hover:bg-brand-100 inline-flex items-center gap-1"
                    >
                      <Crosshair className="w-3 h-3" />
                      {t.zoomToMap}
                    </button>
                    {isLoss && analysisId && (
                      <button
                        type="button"
                        onClick={() => onPlotSpectral(analysisId, row.featureIndex)}
                        className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-slate-700 font-semibold hover:bg-slate-50 inline-flex items-center gap-1"
                      >
                        <LineChart className="w-3 h-3" />
                        {t.spectralBtn}
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
