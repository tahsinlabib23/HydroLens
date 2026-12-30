import { Check, Lock, RotateCw, TriangleAlert } from 'lucide-react';
import { api } from '../../../api/client';
import { say } from '../../../i18n/localise';
import { useRemote } from '../../../state/useRemote';
import { bdDateTime, longDate } from '../../../utils/format';
import { needsRole } from '../../account/roles.ts';
import { WhenReady } from '../../ui/Notes';
import { healthRows, setupRows, type HealthRow } from './healthRows.ts';

function Row({ row }: { row: HealthRow }) {
  return (
    <li className="grid grid-cols-[22px_minmax(0,1fr)] gap-x-3 gap-y-0.5 border-b border-hair py-3 text-sm sm:grid-cols-[22px_minmax(0,300px)_minmax(0,1fr)] sm:gap-x-5">
      <span className="row-span-2 pt-0.5 sm:row-span-1">
        {row.well === null ? null : row.well ? (
          <Check className="h-[18px] w-[18px] text-foam" strokeWidth={2.6} role="img" aria-label={say('fine', 'ঠিক আছে')} />
        ) : (
          <TriangleAlert className="h-[18px] w-[18px] text-place" role="img" aria-label={say('needs attention', 'দেখা দরকার')} />
        )}
      </span>
      <span className="font-semibold leading-snug text-foam">{row.name}</span>
      <div className="min-w-0 leading-snug">
        <span className={row.well === false ? 'text-place-text' : 'text-mist'}>{row.state}</span>
        {row.files && (
          <details className="text-[13px] text-mist">
            <summary className="w-fit py-2.5 hover:text-foam">{say('For the technician', 'প্রযুক্তিকর্মীর জন্য')}</summary>
            <ul lang="en" className="mt-1.5 space-y-0.5 border-l border-sand-deep pl-3.5 text-xs text-haze">
              {row.files.map((file) => (
                <li key={file} className="break-all">
                  {file}
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </li>
  );
}

/** Is the server well: updates, map files, model files, backup. The server only tells reviewers and admins. */
export function ServiceHealth({ overview, may }: { overview: any; may: boolean }) {
  const health = useRemote(may ? 'desk-health' : null, api.getServiceHealth);
  const waiting = health.data ? healthRows(health.data).filter((row) => row.well === false).length : 0;
  return (
    <section aria-labelledby="health-title" className="mt-16">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3 border-b-2 border-sand-deep pb-4">
        <h2 id="health-title" className="text-[26px] font-extrabold leading-[1.15] tracking-[-0.02em] text-foam sm:text-[32px]">
          {!health.data
            ? say('The server', 'সার্ভার')
            : waiting
              ? say(`The server needs somebody in ${waiting} ${waiting === 1 ? 'thing' : 'things'}`, `সার্ভারের ${waiting}টি বিষয় দেখা দরকার`)
              : say('The server is well', 'সার্ভার ঠিক আছে')}
        </h2>
        {health.data && (
          <p className="tabular flex items-center gap-1 text-[13px] text-mist">
            {longDate(health.data.time)}, {bdDateTime(health.data.time).slice(11)}
            <button type="button" onClick={health.reload} disabled={health.state === 'loading'} aria-label={say('Ask the server again', 'সার্ভারকে আবার জিজ্ঞেস করুন')} className="btn-icon">
              <RotateCw className={`h-4 w-4 ${health.state === 'loading' ? 'animate-spin' : ''}`} aria-hidden="true" />
            </button>
          </p>
        )}
      </div>
      {may ? (
        <WhenReady of={health} waiting={say('Asking the server…', 'সার্ভারকে জিজ্ঞেস করা হচ্ছে…')}>
          {(data) => (
            <ul>
              {healthRows(data).map((row) => (
                <Row key={row.id} row={row} />
              ))}
            </ul>
          )}
        </WhenReady>
      ) : (
        <p className="flex items-center gap-2.5 border-b border-hair py-3.5 text-sm text-mist">
          <Lock className="h-4 w-4 shrink-0 text-sand" aria-hidden="true" />
          {needsRole('upazila_reviewer')}: {say('updates, map files, AI models and backups', 'হালনাগাদ, মানচিত্র, এআই মডেল ও কপির খবর')}
        </p>
      )}
      <ul>
        {setupRows(overview).map((row) => (
          <Row key={row.id} row={row} />
        ))}
      </ul>
    </section>
  );
}
