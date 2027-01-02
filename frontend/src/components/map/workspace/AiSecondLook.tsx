import { Sparkles } from 'lucide-react';
import { say } from '../../../i18n/localise';
import { useWorkspace } from '../../../state/Workspace';
import { refusalWords } from '../../review/serverWords';
import { Problem, Waiting } from '../../ui/Notes';
import { MAP_COLOURS } from '../layerCatalog';
import { LegendMark } from './LegendMark';

/** The server sends at most this many shapes, the largest first. */
const MOST_SENT = 250;

/** The AI model on the server looks at the pictures of the open check; its marks appear on the map. */
export function AiSecondLook({ className = '' }: { className?: string }) {
  const { mlResult, mlGeoJson, mlRunning, mlError, runAiCheck, selectedAnalysisId, goTo, simple } = useWorkspace();
  const found = mlGeoJson?.features.length ?? 0;
  const engine = String((mlResult as any)?.engine_used || mlResult?.model_type || '');
  const trained = (mlResult as any)?.model_mode === 'field_trained';
  return (
    <div className={className}>
      <p className="text-xs leading-relaxed text-mist">
        {say('A model on our server looks at the same pictures and marks bare or built-up ground and plants.', 'আমাদের সার্ভারের একটি মডেল একই ছবি দেখে খালি বা নির্মিত জমি ও গাছপালা চিহ্নিত করে।')}
      </p>
      {mlRunning ? (
        <Waiting className="mt-3">{say('The model is looking at the pictures. This can take a minute.', 'মডেল ছবি দেখছে। এক মিনিট লাগতে পারে।')}</Waiting>
      ) : (
        !mlResult && (
          <button type="button" disabled={!selectedAnalysisId} onClick={() => void runAiCheck()} className="btn btn-sm btn-quiet mt-3 !min-h-[40px]">
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            {say('Run the AI look', 'এআই দিয়ে দেখুন')}
          </button>
        )
      )}
      {mlError && !mlRunning && <Problem className="mt-3" message={refusalWords({ text: mlError })} />}
      {mlResult && !mlRunning && (
        <div role="status" className="mt-3">
          <p className="flex items-center gap-2.5 text-sm font-semibold text-foam">
            <LegendMark colour={MAP_COLOURS.ai} mark="dashed" />
            {found === 0
              ? say('The model marked nothing here.', 'মডেল এখানে কিছু চিহ্নিত করেনি।')
              : found >= MOST_SENT
                ? say(`The ${found} largest areas are marked on the map`, `সবচেয়ে বড় ${found}টি জায়গা মানচিত্রে চিহ্নিত`)
                : say(`${found} ${found === 1 ? 'area' : 'areas'} marked on the map`, `মানচিত্রে ${found}টি জায়গা চিহ্নিত`)}
          </p>
          <p className="mt-1.5 text-xs leading-relaxed text-haze">
            {!simple && (engine === 'pytorch_unet'
              ? say('Made with the U-Net model. It learned from worldwide land maps, not from this place.', 'ইউ-নেট মডেল দিয়ে তৈরি। এটি সারা বিশ্বের ভূমির মানচিত্র থেকে শিখেছে, এই এলাকা থেকে নয়।')
              : trained
                ? say('Made with the simple model, which learned from field checks.', 'সরল মডেল দিয়ে তৈরি, যা মাঠের যাচাই থেকে শিখেছে।')
                : say('Made with a simple, untested model, because U-Net is not installed on this server.', 'সরল ও অপরীক্ষিত মডেল দিয়ে তৈরি, কারণ এই সার্ভারে ইউ-নেট বসানো নেই।'))}{' '}
            {say('Check on the ground before you act on it.', 'কিছু করার আগে মাঠে যাচাই করুন।')}
          </p>
          <button type="button" onClick={() => goTo('review')} className="btn-text mt-0.5 text-xs font-semibold">
            {say('More about the AI', 'এআই সম্পর্কে আরও')}
          </button>
        </div>
      )}
    </div>
  );
}
