import { MapPinned, Sparkles } from 'lucide-react';
import { api } from '../../api/client';
import { say } from '../../i18n/localise';
import { useRemote } from '../../state/useRemote';
import { useWorkspace } from '../../state/Workspace';
import type { MLPredictionResponse, ModelStatusResponse } from '../../types/canalwatch';
import { LegendMark } from '../map/workspace/LegendMark';
import { MAP_COLOURS } from '../map/layerCatalog';
import { SERIES } from '../ui/chart';
import { Problem, Waiting, WhenReady } from '../ui/Notes';
import { ModelScores } from './ModelScores';
import { refusalWords } from './serverWords';

/** The server sends at most this many shapes, the largest first. */
const MOST_SENT = 250;

/** The model on the server looks at the pictures of the open check: what it is, what it says, and what to make of it. */
export function AiReview() {
  const { activeRegionId, mlResult, mlRunning, mlError, runAiCheck, selectedAnalysisId } = useWorkspace();
  const model = useRemote<ModelStatusResponse>('model', api.getModelStatus);
  const caveat = mlResult?.caveat?.startsWith('Radar') ? mlResult.caveat : model.data?.sar_label_caveat;
  return (
    <>
      <div className="grid gap-x-16 gap-y-9 lg:grid-cols-[360px_minmax(0,1fr)]">
        <div className="space-y-5 text-sm leading-relaxed text-mist">
          <WhenReady of={model} waiting={say('Asking which model is on the server…', 'সার্ভারে কোন মডেল আছে দেখা হচ্ছে…')}>
            {(status) => <WhichModel status={status} regionId={activeRegionId} />}
          </WhenReady>
          <p>
            {say('It cannot tell sand from a filled canal, or water hyacinth from a rice field. It does not know who changed the land, or why.', 'এটি বালু আর ভরাট খাল, বা কচুরিপানা আর ধানখেত আলাদা করতে পারে না। কে জমি বদলেছে বা কেন, তা-ও জানে না।')}
          </p>
          {caveat && (
            <div className="text-place-text">
              <p>
                {say('The scores of its radar part come from a land map of 2021, not from canals people have visited. Do not trust it alone on blocked canals.', 'এর রাডার অংশের স্কোর ২০২১ সালের ভূমির মানচিত্র থেকে নেওয়া, মানুষের দেখা খাল থেকে নয়। বন্ধ খালের ব্যাপারে শুধু এর ওপর ভরসা করবেন না।')}
              </p>
              <details className="mt-1 text-xs text-mist">
                <summary className="w-fit font-semibold hover:text-foam max-[720px]:py-2">{say('The full note', 'পুরো নোট (ইংরেজিতে)')}</summary>
                <p lang="en" className="mt-1.5">
                  {caveat}
                </p>
              </details>
            </div>
          )}
        </div>
        <div className="min-w-0">
          {!mlResult && !mlRunning && (
            <div className="flex flex-wrap items-center gap-x-6 gap-y-4 border-y border-line py-6">
              <button type="button" disabled={!selectedAnalysisId} onClick={() => void runAiCheck()} className="btn btn-primary">
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                {say('Ask the AI about the open check', 'খোলা পর্যবেক্ষণ নিয়ে এআইকে জিজ্ঞেস করুন')}
              </button>
              <p className="max-w-sm text-sm leading-relaxed text-mist">
                {selectedAnalysisId
                  ? say('It looks at the later picture and sorts the ground into water, plants and bare or built-up land. Up to a minute.', 'এটি পরের ছবিটি দেখে মাটিকে পানি, গাছপালা এবং খালি বা নির্মিত জমিতে ভাগ করে। এক মিনিট পর্যন্ত লাগে।')
                  : say('There is no check to look at yet. Make one first.', 'দেখার মতো কোনো পর্যবেক্ষণ এখনো নেই। আগে একটি করুন।')}
              </p>
            </div>
          )}
          {mlRunning && <Waiting className="py-6">{say('The model is looking at the pictures. This can take a minute.', 'মডেল ছবি দেখছে। এক মিনিট লাগতে পারে।')}</Waiting>}
          {mlError && !mlRunning && <Problem className="mt-5" message={refusalWords({ text: mlError })} onRetry={() => void runAiCheck()} />}
          {mlResult && !mlRunning && <Answer result={mlResult} />}
        </div>
      </div>
      {Boolean(model.data?.unet_ablation?.length) && <ModelScores status={model.data!} />}
    </>
  );
}

const percent = (v: unknown): string | null => (typeof v === 'number' && Number.isFinite(v) ? `${(v * 100).toFixed(1)}%` : null);

function WhichModel({ status, regionId }: { status: ModelStatusResponse; regionId: string | null }) {
  const net = status.unet_checkpoint;
  const learnedHere = Boolean(regionId && status.trained_regions?.includes(regionId));
  const practice = percent(status.unet_metrics?.best_val_miou);
  const test = percent(status.unet_metrics?.test_metrics?.miou);
  return (
    <div>
      <h3 className="text-base font-bold text-foam">
        {net ? say('A trained image model is installed', 'প্রশিক্ষিত ছবি-মডেল বসানো আছে') : learnedHere ? say('A simple model, trained on field checks', 'সরল মডেল, মাঠের যাচাই থেকে শেখা') : say('Only a simple, untested model is here', 'এখানে শুধু একটি সরল, অপরীক্ষিত মডেল আছে')}
      </h3>
      <p className="mt-2">
        {net
          ? say('It is a U-Net, a kind of neural network that colours in a picture dot by dot. It learned from a worldwide land map, not from this place.', 'এটি ইউ-নেট, এক ধরনের নিউরাল নেটওয়ার্ক, যা ছবির প্রতিটি বিন্দু আলাদা করে চেনে। এটি সারা বিশ্বের ভূমির মানচিত্র থেকে শিখেছে, এই এলাকা থেকে নয়।')
          : say('The larger image model (U-Net) is not installed on this server. ', 'বড় ছবি-মডেল (ইউ-নেট) এই সার্ভারে বসানো নেই। ') +
            (learnedHere
              ? say(`The simple one learned from ${status.training_samples || 'the'} field checks.`, `সরলটি ${status.training_samples || ''} মাঠের যাচাই থেকে শিখেছে।`)
              : say('The simple one works by fixed rules about how water, plants and soil reflect light. Nobody has measured how often it is right.', 'সরলটি পানি, গাছ ও মাটি কীভাবে আলো ফেরায় সেই বাঁধা নিয়মে চলে। এটি কতবার ঠিক হয় তা কেউ মেপে দেখেননি।'))}
      </p>
      {(practice || test) && (
        <p className="mt-2 text-foam">
          {test && say(`Agreement with the land map on new images: ${test}. `, `নতুন ছবিতে ভূমির মানচিত্রের সাথে মিল: ${test}। `)}
          {practice && say(`On the images it practised with: ${practice}.`, `অনুশীলনের ছবিতে: ${practice}।`)}
        </p>
      )}
      {status.pytorch_available === false && <p className="mt-2 text-place-text">{say('The software that runs the U-Net is missing on this server.', 'ইউ-নেট চালানোর সফটওয়্যার এই সার্ভারে নেই।')}</p>}
    </div>
  );
}

/** Water, bare ground and plants never touch in the band in an order that colour-blind readers would mix up. */
const CLASSES = [
  { key: 'open_water', colour: SERIES[0] as string, name: () => say('Water', 'পানি') },
  { key: 'bare_fill_or_built', colour: SERIES[1] as string, name: () => say('Bare or built', 'খালি বা নির্মিত') },
  { key: 'unchanged_land', colour: '#8fa5a3', name: () => say('Other land', 'অন্য জমি') },
  { key: 'vegetation_blockage', colour: SERIES[3] as string, name: () => say('Plants', 'গাছপালা') },
];

function Answer({ result }: { result: MLPredictionResponse }) {
  const { goTo, showLayer, runAiCheck } = useWorkspace();
  const more = result as any;
  const shapes = result.geojson?.features ?? result.features ?? [];
  const count = (name: string) => shapes.filter((f) => f.properties?.predicted_class === name).length;
  const [bare, plants] = [count('bare_fill_or_built'), count('vegetation_blockage')];
  const rows = CLASSES.map((c) => ({ ...c, of: more.class_summary?.[c.key] })).filter((r) => r.of && r.of.area_ha > 0);
  const net = more.engine_used === 'pytorch_unet';
  const trained = more.model_mode === 'field_trained';
  return (
    <div role="status">
      <p className="text-xl font-bold leading-snug tracking-[-0.01em] text-foam">
        {shapes.length === 0
          ? say('The model marked nothing here.', 'মডেল এখানে কিছু চিহ্নিত করেনি।')
          : shapes.length >= MOST_SENT
            ? say(`The model marked many areas. The ${shapes.length} largest are on the map.`, `মডেল অনেক জায়গা চিহ্নিত করেছে। সবচেয়ে বড় ${shapes.length}টি মানচিত্রে আছে।`)
            : say(`The model marked ${shapes.length} ${shapes.length === 1 ? 'area' : 'areas'}.`, `মডেল ${shapes.length}টি জায়গা চিহ্নিত করেছে।`)}
      </p>
      {shapes.length > 0 && (
        <p className="mt-1.5 text-sm text-mist">
          {say(`${bare} look bare or built on, ${plants} look covered by plants.`, `${bare}টি দেখতে খালি বা নির্মিত, ${plants}টি গাছপালায় ঢাকা।`)}
        </p>
      )}
      {rows.length > 0 && (
        <figure className="mt-6">
          <figcaption className="text-sm font-semibold text-foam">{say('What the model sees in the compared part of the later picture', 'পরের ছবির তুলনা করা অংশে মডেল যা দেখছে')}</figcaption>
          <div aria-hidden="true" className="mt-3 flex h-9 gap-[2px]">
            {rows.map((r) => (
              <span key={r.key} title={`${r.name()}, ${Math.round(r.of.share_pct)}%`} className="min-w-[3px] first:rounded-l-md last:rounded-r-md" style={{ flexGrow: r.of.share_pct, flexBasis: 0, background: r.colour }} />
            ))}
          </div>
          <table className="mt-3 w-full text-left text-sm">
            <thead className="text-xs text-haze">
              <tr>
                <th scope="col" className="py-1.5 font-semibold">{say('Ground', 'মাটির ধরন')}</th>
                <th scope="col" className="py-1.5 text-right font-semibold">{say('Share', 'অংশ')}</th>
                <th scope="col" className="py-1.5 text-right font-semibold">{say('Hectares', 'হেক্টর')}</th>
                <th scope="col" className="py-1.5 pl-4 text-right font-semibold max-[420px]:hidden">{say('How sure it says it is', 'নিজে যতটা নিশ্চিত বলে')}</th>
              </tr>
            </thead>
            <tbody className="tabular">
              {rows.map((r) => (
                <tr key={r.key} className="border-t border-hair">
                  <th scope="row" className="py-2 font-semibold text-foam">
                    <span aria-hidden="true" className="mr-2.5 inline-block h-3 w-3 rounded-[3px] align-[-1px]" style={{ background: r.colour }} />
                    {r.name()}
                  </th>
                  <td className="py-2 text-right text-foam">{Math.round(r.of.share_pct)}%</td>
                  <td className="py-2 text-right text-mist">{Number(r.of.area_ha).toLocaleString('en-US', { maximumFractionDigits: 0 })}</td>
                  <td className="py-2 pl-4 text-right text-mist max-[420px]:hidden">{Math.round(Number(r.of.mean_probability) * 100)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </figure>
      )}
      <p className="mt-4 text-sm leading-relaxed text-place-text">
        {net
          ? say('Made with the U-Net model, which learned from a worldwide land map.', 'ইউ-নেট মডেল দিয়ে তৈরি, যা সারা বিশ্বের ভূমির মানচিত্র থেকে শিখেছে।')
          : trained
            ? say('Made with the simple model that learned from field checks.', 'মাঠের যাচাই থেকে শেখা সরল মডেল দিয়ে তৈরি।')
            : say('Made with the simple, untested model. How sure it says it is has never been compared with reality.', 'সরল, অপরীক্ষিত মডেল দিয়ে তৈরি। এটি নিজেকে যতটা নিশ্চিত বলে, তা বাস্তবের সাথে কখনো মেলানো হয়নি।')}{' '}
        {say('Check on the ground before you act on it.', 'কিছু করার আগে মাঠে যাচাই করুন।')}
      </p>
      {(result.caveat || result.notice) && (
        <details className="mt-2 text-xs text-mist">
          <summary className="w-fit font-semibold hover:text-foam max-[720px]:py-2">{say("The server's own note", 'সার্ভারের নিজের নোট (ইংরেজিতে)')}</summary>
          <p lang="en" className="mt-1.5 max-w-prose leading-relaxed">
            {[result.caveat, result.notice].filter(Boolean).join(' ')}
            {more.checkpoint && ` Checkpoint: ${more.checkpoint}.`}
          </p>
        </details>
      )}
      <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2.5">
        {shapes.length > 0 && (
          <button
            type="button"
            className="btn btn-quiet"
            onClick={() => {
              showLayer('ml-prob', true);
              goTo('map');
            }}
          >
            <MapPinned className="h-4 w-4" aria-hidden="true" />
            {say('See them on the map', 'মানচিত্রে দেখুন')}
          </button>
        )}
        <span className="flex items-center gap-2 text-xs text-mist">
          <LegendMark colour={MAP_COLOURS.ai} mark="dashed" />
          {say('This is how they are drawn there', 'সেখানে এভাবে আঁকা থাকে')}
        </span>
        <button type="button" className="btn-text text-xs font-semibold" onClick={() => void runAiCheck()}>
          {say('Ask again', 'আবার জিজ্ঞেস করুন')}
        </button>
      </div>
    </div>
  );
}
