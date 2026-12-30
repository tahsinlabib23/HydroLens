import { useState } from 'react';
import { Lock } from 'lucide-react';
import { api } from '../../../api/client';
import { say } from '../../../i18n/localise';
import { bdDateTime, longDate } from '../../../utils/format';
import { needsRole } from '../../account/roles.ts';
import { useSending } from '../../account/useSending';
import { lastRun, TRAINING_RUN, type PipelineRun } from './pipelineRuns.ts';
import { RunButton, RunError } from './RunButton';
import { StaffGauge } from './StaffGauge';

interface Pool {
  field_verified_2026_labels?: number;
  total_field_observations?: number;
  min_labels_for_finetune?: number;
}

/** Are there enough field reports, confirmed by officials, to try training the AI again? Nothing is trained here. */
export function TrainingCheck({ pool = {}, model, runs, may, onRan }: { pool?: Pool; model?: any; runs: PipelineRun[]; may: boolean; onRan: () => void }) {
  const { busy, error, send } = useSending();
  const [fresh, setFresh] = useState<PipelineRun | null>(null);
  const run = fresh ?? lastRun(runs, TRAINING_RUN);
  const have = pool.field_verified_2026_labels ?? 0;
  const need = pool.min_labels_for_finetune ?? 0;
  const enough = need > 0 && have >= need;
  const next = run?.summary_json?.next_step;

  return (
    <section aria-labelledby="training-title" className="mt-16 grid gap-x-14 gap-y-8 border-t border-line pt-10 md:grid-cols-[minmax(0,1fr)_minmax(0,400px)]">
      <div>
        <h2 id="training-title" className="max-w-xl text-[26px] font-extrabold leading-[1.15] tracking-[-0.02em] text-foam sm:text-[32px]">
          {enough ? say('There are enough reports to try a new AI model', 'নতুন এআই মডেল পরীক্ষা করার মতো রিপোর্ট আছে') : say('The AI learns from reports you have confirmed', 'আপনাদের যাচাই করা রিপোর্ট থেকেই এআই শেখে')}
        </h2>
        <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-mist">
          {enough
            ? say(`${have} field reports are confirmed. ${need} are needed to try. A person starts the training and compares the result with the model in use.`, `মাঠের ${have}টি রিপোর্ট নিশ্চিত হয়েছে। চেষ্টা করতে লাগে ${need}টি। একজন মানুষ শেখানো শুরু করেন এবং চালু মডেলের সঙ্গে তুলনা করেন।`)
            : say(
                `${have} of the ${need} confirmed field reports are there. ${Math.max(0, need - have)} more, and a new model can be tried. Until then the model in use stays.`,
                `দরকার ${need}টি নিশ্চিত রিপোর্ট, আছে ${have}টি। আরও ${Math.max(0, need - have)}টি হলে নতুন মডেল পরীক্ষা করা যাবে। ততদিন এখনকার মডেলই চলবে।`,
              )}
        </p>
        <dl className="mt-5 max-w-xl text-sm">
          <div className="flex justify-between gap-6 border-b border-hair py-2.5">
            <dt className="text-mist">{say('Field reports in all', 'মোট মাঠের রিপোর্ট')}</dt>
            <dd className="tabular font-semibold text-foam">{pool.total_field_observations ?? '—'}</dd>
          </div>
          <div className="flex justify-between gap-6 border-b border-hair py-2.5">
            <dt className="text-mist">{say('AI model for satellite pictures', 'স্যাটেলাইট ছবির এআই মডেল')}</dt>
            <dd className="min-w-0 text-right [overflow-wrap:anywhere] font-semibold text-foam">{model?.active_checkpoint || say('not installed on this server', 'এই সার্ভারে নেই')}</dd>
          </div>
        </dl>

        <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2">
          {may ? (
            <RunButton
              busy={busy}
              onRun={() =>
                void send(async () => {
                  setFresh((await api.runRetrainCycle()) as PipelineRun);
                  onRan();
                })
              }
            >
              {busy ? say('Counting…', 'গোনা হচ্ছে…') : say('Count the reports again', 'রিপোর্ট আবার গুনুন')}
            </RunButton>
          ) : (
            <p className="flex items-center gap-2.5 text-sm text-mist">
              <Lock className="h-4 w-4 shrink-0 text-sand" aria-hidden="true" />
              {needsRole('upazila_reviewer')}: {say('count the reports again', 'আবার গোনা')}
            </p>
          )}
          <p role="status" className="tabular text-[13px] text-mist">
            {run ? say(`Counted ${longDate(run.created_at)}, ${bdDateTime(run.created_at).slice(11)}. Nothing was trained.`, `গোনা হয়েছে ${longDate(run.created_at)}, ${bdDateTime(run.created_at).slice(11)}। কিছু শেখানো হয়নি।`) : say('Not counted yet', 'এখনো গোনা হয়নি')}
          </p>
        </div>
        <RunError message={error} />
        {next && (
          <details className="mt-3 text-[13px] text-mist">
            <summary className="w-fit py-2.5 font-semibold hover:text-foam">{say('For the technician: the next step on the server', 'প্রযুক্তিকর্মীর জন্য: সার্ভারে পরের ধাপ')}</summary>
            <code lang="en" className="mt-2 block break-words border-l border-sand-deep pl-3.5 text-xs leading-relaxed">
              {next}
            </code>
          </details>
        )}
      </div>
      {need > 0 && <StaffGauge have={have} need={need} />}
    </section>
  );
}
