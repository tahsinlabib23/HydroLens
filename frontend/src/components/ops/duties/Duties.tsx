import { useCan } from '../../../utils/session';
import { say } from '../../../i18n/localise';
import type { Remote } from '../../../state/useRemote';
import { bdDateTime, longDate } from '../../../utils/format';
import { WhenReady } from '../../ui/Notes';
import { runInWords, type PipelineRun } from './pipelineRuns.ts';
import { PlacesCheck } from './PlacesCheck';
import { PublicSummary } from '../PublicSummary';
import { ScannedPlaces } from './ScannedPlaces';
import { ServiceHealth } from './ServiceHealth';
import { TrainingCheck } from './TrainingCheck';

/** What keeps the service honest: does every place have a check, is there enough to train on, is the server well. */
export function Duties({ overview }: { overview: Remote<any> }) {
  const reviewer = useCan('upazila_reviewer');
  return (
    <div className="mx-auto max-w-[1240px] px-5 pt-9 sm:px-8">
      <WhenReady of={overview} waiting={say('Fetching the state of the data…', 'তথ্যের অবস্থা আনা হচ্ছে…')}>
        {(now) => {
          const runs: PipelineRun[] = now.recent_pipeline_runs ?? [];
          return (
            <>
              <PlacesCheck runs={runs} onRan={overview.reload} />
              <TrainingCheck pool={now.gov_connectors?.active_learning_pool} model={now.model_registry} runs={runs} may={reviewer} onRan={overview.reload} />
              {reviewer && <ScannedPlaces />}
              <PublicSummary />
              <ServiceHealth overview={now} may={reviewer} />
              {runs.length > 0 && (
                <section aria-labelledby="runs-title" className="mt-16">
                  <h2 id="runs-title" className="border-b-2 border-sand-deep pb-2.5 text-xl font-extrabold tracking-[-0.01em] text-foam">
                    {say('Checks that ran last', 'শেষে যেসব পরীক্ষা চলেছে')}
                  </h2>
                  <ol className="text-sm">
                    {runs.map((run) => {
                      const { what, result } = runInWords(run);
                      return (
                        <li key={run.id} className="grid gap-x-6 gap-y-0.5 border-b border-hair py-3 sm:grid-cols-[190px_minmax(0,1fr)_minmax(0,1fr)]">
                          <span className="tabular text-mist">
                            {longDate(run.created_at)}, {bdDateTime(run.created_at).slice(11)}
                          </span>
                          <span className="font-semibold text-foam">{what}</span>
                          <span className="text-mist">{result}</span>
                        </li>
                      );
                    })}
                  </ol>
                </section>
              )}
            </>
          );
        }}
      </WhenReady>
    </div>
  );
}
