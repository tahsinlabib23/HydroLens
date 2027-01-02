import { useEffect, useState, type ReactNode } from 'react';
import { MapPin, SplitSquareHorizontal } from 'lucide-react';
import { api } from '../../../api/client';
import { say } from '../../../i18n/localise';
import { useRemote } from '../../../state/useRemote';
import { useWorkspace } from '../../../state/Workspace';
import { useSending } from '../../account/useSending';
import { SaveFile } from '../../review/SaveFile';
import { dateRange, formatHectares, longDate } from '../../../utils/format';
import { GroundPicture } from './GroundPicture';
import { kindName as reportKindName } from '../../community/reportKinds.ts';
import { kindOfCase } from './caseKinds.ts';
import type { OpsCase } from './caseSteps.ts';
import { writeSpot } from './spotText.ts';

/** Metres of ground in the picture: close to an exact spot, wider when only the place is known. */
const CLOSE = 1_800;
const WIDE = 9_000;

/** Where the case is on the ground, and the facts it was opened with. */
export function CasePlace({ item, place }: { item: OpsCase; place: string }) {
  const { regions, activeRegionId, selectedAnalysisId, analysisGeoJson, selectPlace, openNewCheck, showOnMap, addPlace } = useWorkspace();
  const { busy, error, send } = useSending();
  const region = regions.find((r) => r.id === item.region_id);
  // the public list leaves out scanned places that are not approved: such a place is fetched before it is opened
  const atPlace = (then: () => void) =>
    void send(async () => {
      if (!region) addPlace(await api.getRegion(item.region_id), false);
      then();
    });
  const exact = item.latitude !== null && item.longitude !== null;
  const [lat, lon] = exact ? [item.latitude!, item.longitude!] : (region?.center ?? []);

  // the marks of the check behind the case; the open check is there already
  const here = item.analysis_id !== null && item.analysis_id === selectedAnalysisId;
  const check = useRemote<any>(item.analysis_id && `case-check:${item.analysis_id}`, () => api.getAnalysisDetail(item.analysis_id!));
  const shapes = useRemote<GeoJSON.FeatureCollection>(item.analysis_id && !here ? `case-marks:${item.analysis_id}` : null, () => api.getAnalysisGeoJson(item.analysis_id!));
  const dates = dateRange(check.data?.before?.datetime, check.data?.after?.datetime);

  // the map opens at the place of the case; the spot is asked for once that place is the open one
  const [going, setGoing] = useState(false);
  useEffect(() => {
    if (!going || !exact || activeRegionId !== item.region_id) return;
    setGoing(false);
    showOnMap(item.latitude!, item.longitude!);
  }, [going, exact, activeRegionId, item, showOnMap]);

  const kind = kindOfCase(item.category);
  const facts: Array<[string, ReactNode] | null> = [
    [say('Place', 'এলাকা'), place],
    [say('Exact spot', 'নির্দিষ্ট জায়গা'), exact ? <span className="tabular">{writeSpot({ lat: item.latitude!, lon: item.longitude! })}</span> : say('not written down', 'লেখা হয়নি')],
    kind ? [say('What was seen', 'কী দেখা গেছে'), kind] : null,
    item.area_ha === null ? null : [say('Area', 'আয়তন'), formatHectares(item.area_ha)],
    item.analysis_id ? [say('Satellite check', 'স্যাটেলাইট পর্যবেক্ষণ'), dates || (check.state === 'loading' ? '…' : say('no longer saved', 'আর নেই'))] : null,
    item.report
      ? [
          say('Citizen report', 'নাগরিক রিপোর্ট'),
          <>
            <code translate="no" className="font-mono">{item.report.code}</code>, {reportKindName(item.report.category)}
            {item.report.has_photo && item.observation_id && (
              <a href={api.fileUrl.observationPhoto(item.observation_id)} target="_blank" rel="noreferrer" className="btn-text ml-2 inline">
                {say('See the photo', 'ছবি দেখুন')}
              </a>
            )}
          </>,
        ]
      : null,
    item.notes ? [say('First note', 'প্রথম মন্তব্য'), <span className="whitespace-pre-line break-words">{item.notes}</span>] : null,
    [say('Opened by', 'কে খুলেছেন'), `${item.created_by}, ${longDate(item.created_at)}`],
  ];

  return (
    <div>
      {lat !== undefined && lon !== undefined && <GroundPicture lat={lat} lon={lon} metres={exact ? CLOSE : WIDE} exact={exact} shapes={here ? analysisGeoJson : shapes.data} />}
      <dl className="mt-4 text-[13px] leading-relaxed">
        {facts.map(
          (fact) =>
            fact && (
              <div key={fact[0]} className="grid grid-cols-[108px_minmax(0,1fr)] gap-x-3 border-b border-hair py-2">
                <dt className="text-haze">{fact[0]}</dt>
                <dd className="min-w-0 text-foam">{fact[1]}</dd>
              </div>
            ),
        )}
      </dl>
      <div className="mt-4 flex flex-wrap gap-2">
        {exact && (
          <button
            type="button"
            disabled={busy}
            className="btn btn-sm btn-quiet min-h-[40px]"
            onClick={() =>
              atPlace(() => {
                selectPlace(item.region_id);
                setGoing(true);
              })
            }
          >
            <MapPin className="h-4 w-4" aria-hidden="true" />
            {say('Show on the map', 'মানচিত্রে দেখান')}
          </button>
        )}
        {item.analysis_id && dates && (
          <button
            type="button"
            disabled={busy}
            className="btn btn-sm btn-quiet min-h-[40px]"
            onClick={() =>
              atPlace(() => {
                openNewCheck(item.region_id, item.analysis_id!);
                selectPlace(item.region_id, 'compare');
              })
            }
          >
            <SplitSquareHorizontal className="h-4 w-4" aria-hidden="true" />
            {say('Before and after', 'আগে ও পরে')}
          </button>
        )}
        <SaveFile small url={api.fileUrl.caseDossier(item.id)} fileName={`hydrolens-case-${item.id.slice(0, 8)}.pdf`} name={say('Case file (PDF)', 'কেস ফাইল (পিডিএফ)')} />
        {exact && (
          <a href={`https://www.google.com/maps?q=${item.latitude},${item.longitude}`} target="_blank" rel="noreferrer" className="btn-text inline-flex items-center text-[13px] font-semibold">
            {say('Find the way (Google Maps)', 'পথ দেখুন (গুগল ম্যাপস)')}
          </a>
        )}
      </div>
      {error && (
        <p role="alert" className="mt-3 text-[13px] leading-relaxed text-loss-text">
          {error}
        </p>
      )}
    </div>
  );
}
