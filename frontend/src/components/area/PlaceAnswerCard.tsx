import { useState } from 'react';
import { MapPin, Share2 } from 'lucide-react';
import { api } from '../../api/client';
import { say } from '../../i18n/localise';
import { useRemote } from '../../state/useRemote';
import { useWorkspace } from '../../state/Workspace';
import { dhakaIsoDate } from '../../utils/format';
import { placeInLanguage } from '../../utils/i18n';
import { answerSpeech, placeAnswer, type CheckFacts, type PlaceFacts } from '../../utils/placeAnswer';
import { ListenButton } from '../common/ListenButton';
import { Waiting } from '../ui/Notes';
import { Answer } from './Answer';
import { ShareCardDialog } from './ShareCardDialog';

/** What the newest check says: for places without a score, and for the people near a canal. */
function useCheckFacts(): CheckFacts | null {
  const { currentAnalysis, analysisExposure } = useWorkspace();
  if (!currentAnalysis?.metrics) return null;
  const near = analysisExposure?.hotspot_corridor;
  const people = near?.available && !near.fallback_to_aoi ? Number(near.estimated_residents) : 0;
  return {
    before: dhakaIsoDate(currentAnalysis.before?.datetime),
    after: dhakaIsoDate(currentAnalysis.after?.datetime),
    waterToLandHa: currentAnalysis.metrics.water_to_land_change?.area_hectares,
    landToWaterHa: currentAnalysis.metrics.new_water_extent?.area_hectares,
    peopleNearChanges: people > 0 ? people : null,
  };
}

/** "How bad is it here?" for the open place, at the top of its file on the map. */
export function PlaceAnswerCard() {
  const { activeRegion, lang, checksState, detailState, selectedAnalysisId, showWarning } = useWorkspace();
  const summary = useRemote<PlaceFacts>(activeRegion?.id ?? null, () => api.getPlaceSummary(activeRegion!.id));
  const check = useCheckFacts();
  const [sharing, setSharing] = useState(false);
  if (!activeRegion || summary.state === 'error' || summary.state === 'missing') return null; // the facts below it still tell what was seen
  const facts = summary.data;
  // places without a score get their answer from the satellite check, so wait for it
  const checkComing = checksState === 'loading' || checksState === 'idle' || (selectedAnalysisId !== null && detailState === 'loading');
  if (!facts || (!facts.banks && checkComing)) return <Waiting className="mb-5">{say('Loading the short answer…', 'সংক্ষিপ্ত উত্তর আনা হচ্ছে…')}</Waiting>;
  const answer = placeAnswer(facts, check, lang);
  const worst = facts.banks?.worst;
  return (
    <section aria-label={say('The short answer', 'সংক্ষিপ্ত উত্তর')} className="mb-5 border-b border-line pb-5">
      <Answer answer={answer} heading={(title) => <h3 className="mt-2 text-xl font-extrabold leading-tight tracking-[-0.01em] text-foam">{title}</h3>}>
        {worst && (
          <button type="button" onClick={() => showWarning('bank', worst.lat, worst.lon, activeRegion.id)} className="btn btn-sm btn-light !min-h-[40px]">
            <MapPin className="h-4 w-4" aria-hidden="true" />
            {say('Show the worst spot', 'সবচেয়ে ঝুঁকির জায়গা দেখুন')}
          </button>
        )}
        <ListenButton text={answerSpeech(activeRegion.label, answer, lang)} about={activeRegion.label} />
        <button type="button" onClick={() => setSharing(true)} className="btn btn-sm btn-quiet !min-h-[40px]">
          <Share2 className="h-4 w-4" aria-hidden="true" />
          {say('Share as a picture', 'ছবি হিসেবে পাঠান')}
        </button>
      </Answer>
      {sharing && (
        <ShareCardDialog
          placeId={activeRegion.id}
          onClose={() => setSharing(false)}
          // a scanned place can be opened by others only after an official has approved it
          link={activeRegion.aoi_source === 'visitor_scan' ? null : `place=${encodeURIComponent(activeRegion.id)}`}
          content={(l) => {
            const region = placeInLanguage({ ...activeRegion, label: activeRegion.label_en || activeRegion.label, district: activeRegion.district_en || activeRegion.district }, l);
            return { place: region.label, district: region.district || '', answer: placeAnswer(facts, check, l) };
          }}
        />
      )}
    </section>
  );
}
