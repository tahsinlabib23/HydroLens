import { say } from '../../../i18n/localise.ts';

/** One check the server has run and saved. */
export interface PipelineRun {
  id: string;
  kind: string;
  status: string;
  summary_json: Record<string, any> | null;
  created_at: string;
}

export const COUNT_RUN = 'scheduled_satellite_check';
export const TRAINING_RUN = 'closed_loop_retrain_check';

/** The runs come newest first. */
export const lastRun = (runs: PipelineRun[] | undefined, kind: string): PipelineRun | null => runs?.find((run) => run.kind === kind) ?? null;

export interface PlaceCount {
  id: string;
  label: string;
  checks: number;
  at: [lat: number, lon: number] | null;
}

/**
 * How many satellite checks each place has, most first. The server also counts places without one: they are the ones to
 * look at. A place it did not count yet (added since the last run) is left out: nothing is known about it.
 * A place the server counted but the app does not know (removed since) keeps its short name.
 */
export function placeCounts(regions: Array<{ id: string; label: string; center: [number, number] }>, counted: Record<string, number>): PlaceCount[] {
  const known = regions.filter((r) => r.id in counted).map((r) => ({ id: r.id, label: r.label, checks: counted[r.id], at: r.center }));
  const others = Object.entries(counted)
    .filter(([id]) => !regions.some((r) => r.id === id))
    .map(([id, checks]) => ({ id, label: id.replaceAll('_', ' '), checks, at: null }));
  return [...known, ...others].sort((a, b) => b.checks - a.checks || a.label.localeCompare(b.label));
}

/** What a run was and how it came out, from its numbers. The server's own sentence still speaks of five places. */
export function runInWords(run: PipelineRun): { what: string; result: string } {
  const s = run.summary_json ?? {};
  if (run.kind === COUNT_RUN) {
    const checks = Object.values((s.saved_analyses_by_pilot ?? {}) as Record<string, number>).reduce((sum, n) => sum + n, 0);
    return {
      what: say('Counted the satellite checks', 'স্যাটেলাইট পর্যবেক্ষণ গোনা'),
      result: say(`${s.pilots_checked ?? '?'} places, ${checks} saved checks`, `${s.pilots_checked ?? '?'}টি এলাকা, ${checks}টি সংরক্ষিত পর্যবেক্ষণ`),
    };
  }
  if (run.kind === TRAINING_RUN)
    return {
      what: say('Counted the reports for training', 'শেখানোর রিপোর্ট গোনা'),
      result: say(`${s.field_verified_labels ?? '?'} of ${s.min_required ?? '?'} needed`, `দরকার ${s.min_required ?? '?'}টি, আছে ${s.field_verified_labels ?? '?'}টি`),
    };
  return { what: run.kind.replaceAll('_', ' '), result: run.status.replaceAll('_', ' ') };
}
