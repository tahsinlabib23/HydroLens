import { useState } from 'react';
import { api } from '../../api/client';
import { say } from '../../i18n/localise';
import { useWorkspace } from '../../state/Workspace';
import { checkJob } from './jobStore';
import { CloudLimit, lastMonths, PeriodFields, periodError, type Period } from './PeriodFields';
import { isBusy } from './serverWords';

type Mode = 'fusion' | 'optical' | 'sar';

/** The server searches the period and compares the newest usable picture with an older one. */
export function AutoCheck() {
  const { activeRegion } = useWorkspace();
  const job = checkJob.use();
  const [mode, setMode] = useState<Mode>('fusion');
  const [period, setPeriod] = useState<Period>(() => lastMonths(12));
  const [cloud, setCloud] = useState(45);
  const [withAi, setWithAi] = useState(true);
  const busy = isBusy(job);
  const ready = Boolean(activeRegion) && !busy && !periodError(period);

  const start = () => {
    if (!activeRegion || !ready) return;
    void checkJob.start(activeRegion.id, async () => {
      const queued = await api.runAutoFusionAnalysis({ region_id: activeRegion.id, mode, start_date: period.start, end_date: period.end, max_cloud: cloud, run_unet: withAi });
      const chosen = queued.scenes_summary;
      return { job_id: queued.job_id, analysis_id: queued.analysis_id, chosen: { mode: queued.resolved_mode, before: chosen?.before?.datetime, after: chosen?.after?.datetime } };
    }, withAi);
  };

  const modes: Array<{ value: Mode; name: string; about: string }> = [
    { value: 'fusion', name: say('Photos and radar', 'ছবি ও রাডার'), about: say('The fullest check. If cloud hides the ground, it goes on with radar alone.', 'সবচেয়ে পূর্ণ পর্যবেক্ষণ। মেঘে মাটি ঢাকা থাকলে শুধু রাডার দিয়ে চলে।') },
    { value: 'optical', name: say('Photos only', 'শুধু ছবি'), about: say('Easy to check by eye. Needs two days with a clear sky.', 'চোখে মিলিয়ে দেখা সহজ। দুটি মেঘমুক্ত দিন লাগে।') },
    { value: 'sar', name: say('Radar only', 'শুধু রাডার'), about: say('Works through cloud and at night, so also in the monsoon. Shows less detail.', 'মেঘ ও রাতেও কাজ করে, তাই বর্ষাতেও চলে। খুঁটিনাটি কম দেখায়।') },
  ];

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        start();
      }}
      className="grid gap-x-16 gap-y-9 lg:grid-cols-[minmax(0,1fr)_400px]"
    >
      <fieldset disabled={busy} className="min-w-0">
        <legend className="mb-1 text-sm font-semibold text-foam">{say('What to compare', 'কী তুলনা হবে')}</legend>
        {modes.map((m) => (
          <label key={m.value} className={`flex cursor-pointer items-center gap-5 border-b border-hair py-4 transition-opacity duration-300 ${mode === m.value ? '' : 'opacity-75 hover:opacity-100'}`}>
            <input type="radio" name="review-mode" value={m.value} checked={mode === m.value} onChange={() => setMode(m.value)} className="h-5 w-5 shrink-0 accent-accent" />
            <PassDrawing mode={m.value} />
            <span className="min-w-0">
              <span className="block text-base font-bold text-foam">{m.name}</span>
              <span className="mt-0.5 block text-sm leading-relaxed text-mist">{m.about}</span>
            </span>
          </label>
        ))}
        <label className="flex cursor-pointer items-start gap-5 py-4">
          <input type="checkbox" checked={withAi} onChange={(e) => setWithAi(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-accent" />
          <span>
            <span className="block text-sm font-bold text-foam">{say('Also ask the AI for a second look', 'এআইয়েরও দ্বিতীয় মত নিন')}</span>
            <span className="mt-0.5 block text-sm leading-relaxed text-mist">{say('Takes about a minute longer. You can also do it later.', 'মিনিটখানেক বেশি লাগে। পরেও করা যায়।')}</span>
          </span>
        </label>
      </fieldset>
      <div className="space-y-6">
        <PeriodFields value={period} onChange={setPeriod} disabled={busy} />
        {mode !== 'sar' && <CloudLimit value={cloud} onChange={setCloud} disabled={busy} />}
        <p className="text-sm leading-relaxed text-mist">
          {say('HydroLens takes the newest usable picture of this period and compares it with an older one, at least two weeks earlier.', 'HydroLens এই সময়ের সবচেয়ে নতুন ব্যবহারযোগ্য ছবিটি নেয় এবং অন্তত দুই সপ্তাহ আগের একটি ছবির সাথে তুলনা করে।')}
        </p>
        <div>
          <button type="submit" disabled={!ready} className="btn btn-primary w-full sm:w-auto">
            {busy ? say('A check is running', 'একটি পর্যবেক্ষণ চলছে') : say('Start the check', 'পর্যবেক্ষণ শুরু করুন')}
          </button>
          <p className="mt-2.5 text-xs leading-relaxed text-haze">{say('Takes two to five minutes. The number of checks per hour is limited.', 'দুই থেকে পাঁচ মিনিট লাগে। প্রতি ঘণ্টায় পর্যবেক্ষণের সংখ্যা সীমিত।')}</p>
        </div>
      </div>
    </form>
  );
}

/** How the satellite sees the river: sunlight stopped by a cloud, radar waves going through it. */
function PassDrawing({ mode }: { mode: Mode }) {
  const sun = mode !== 'sar';
  const radar = mode !== 'optical';
  return (
    <svg aria-hidden="true" viewBox="0 0 96 64" className="h-16 w-24 shrink-0 max-[420px]:hidden" fill="none" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2 56c14-5 20 3 33-1s20-6 32-1 20 1 27-1" className="stroke-sand" strokeWidth="1.6" />
      <path d="M34 58c5 2 13 2 18-.5s12-2 17 0" className="stroke-accent" strokeWidth="3" />
      {sun && (
        <>
          <path d="M22 14 16 50M28 14l-1 36M34 14l5 36" className="stroke-foam/70" strokeWidth="1.3" />
          <path d="M20 5h16v7H20zM12 6.5h6v4h-6zM38 6.5h6v4h-6z" className="stroke-foam" strokeWidth="1.5" />
        </>
      )}
      {radar && (
        <>
          <path d="M68 5h12v7H68zM57 6.5h9v4h-9zM82 6.5h9v4h-9z" className="stroke-foam" strokeWidth="1.5" />
          <path d="M69 18q5 4 10 0M66 25q8 6 16 0M63 32q11 8 22 0M60 39q14 10 28 0M57 46q17 11 34 0" className="stroke-accent-text" strokeWidth="1.3" />
          <path d="M61 30a5 5 0 0 1 1-9.800 8 8 0 0 1 15-1.500 6 6 0 0 1 9.500 5.600 3.600 3.600 0 0 1-1 5.700Z" className="fill-abyss/60 stroke-mist" strokeWidth="1.3" />
        </>
      )}
    </svg>
  );
}
