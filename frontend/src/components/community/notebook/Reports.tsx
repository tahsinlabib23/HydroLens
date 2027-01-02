import { useEffect, useState } from 'react';
import { PenLine } from 'lucide-react';
import { say } from '../../../i18n/localise';
import { useWorkspace } from '../../../state/Workspace';
import type { ObservationItem } from '../../../types/canalwatch';
import { longDate } from '../../../utils/format';
import { useCan } from '../../../utils/session';
import { Problem, Waiting } from '../../ui/Notes';
import { KindPicture } from '../KindPicture';
import { kindName } from '../reportKinds';
import { MarginDate, Row } from './Page';
import { ReportEntry } from './ReportEntry';

/** The server gives no more at once, and useMapLayers asks for this many. */
const MOST = 200;
const FIRST_SHOWN = 8;

export const seenAt = (report: ObservationItem) => report.observed_at || report.created_at;
export const entryId = (report: { id: string }) => `report-${report.id}`;

/** Newest first by the day it was seen; the server sorts by the day it was sent. */
export const newestFirst = (reports: ObservationItem[]) => [...reports].sort((a, b) => Date.parse(seenAt(b)) - Date.parse(seenAt(a)));

/** `wanted`: a report that was pressed on the picture; a new object each time. */
export function Reports({ onPoint, wanted }: { onPoint: (id: string | null) => void; wanted: { id: string } | null }) {
  const { activeRegion, observations, observationsState, observationsMessage, reloadObservations, openDialog } = useWorkspace();
  const official = useCan('upazila_reviewer');
  const [kind, setKind] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  useEffect(() => {
    if (!wanted) return;
    setKind(null);
    setAll(true);
    // after the whole list has been drawn
    const frame = requestAnimationFrame(() => {
      const entry = document.getElementById(entryId(wanted));
      const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      entry?.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'center' });
      entry?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [wanted]);

  if (!observations.length && observationsState !== 'ready') {
    return (
      <Row className="pb-20">{observationsState === 'error' || observationsState === 'missing' ? <Problem message={observationsMessage} onRetry={reloadObservations} /> : <Waiting>{say('Opening the notebook…', 'খাতা খোলা হচ্ছে…')}</Waiting>}</Row>
    );
  }
  if (!observations.length) {
    return (
      <Row margin={<MarginDate text={longDate(new Date().toISOString())} />} className="pb-20">
        <h2 className="max-w-[18ch] text-[26px] font-extrabold leading-tight tracking-[-0.02em] text-foam sm:text-[32px]">{say('Nothing written here yet', 'এখানে এখনো কিছু লেখা হয়নি')}</h2>
        <p className="mt-3 max-w-[48ch] text-base leading-relaxed text-mist">
          {say(
            `A satellite passes every few days. People at ${activeRegion?.label ?? 'this place'} see the bank every day. If something has changed, or if all is well, write the first note.`,
            `স্যাটেলাইট আসে কয়েক দিন পর পর। ${activeRegion?.label ?? 'এই এলাকার'} মানুষ নদী ও খাল দেখেন প্রতিদিন। কিছু বদলালে, বা সব ঠিক থাকলেও, প্রথম কথাটি আপনিই লিখুন।`,
          )}
        </p>
        <button type="button" onClick={() => openDialog('report')} className="btn btn-primary mt-6">
          <PenLine className="h-[18px] w-[18px]" aria-hidden="true" />
          {say('Write the first report', 'প্রথম রিপোর্ট লিখুন')}
        </button>
      </Row>
    );
  }

  const counts = new Map<string, number>();
  observations.forEach((o) => counts.set(o.category, (counts.get(o.category) || 0) + 1));
  const chosen = kind && counts.has(kind) ? kind : null;
  const sorted = newestFirst(chosen ? observations.filter((o) => o.category === chosen) : observations);
  const shown = all ? sorted : sorted.slice(0, FIRST_SHOWN);
  let lastDay = '';

  return (
    <div className="pb-16">
      {counts.size > 1 && (
        <Row className="pb-9">
          <div role="group" aria-label={say('Show one kind of report', 'এক ধরনের রিপোর্ট দেখুন')} className="flex flex-wrap gap-x-6 gap-y-1">
            {[...counts].sort((a, b) => b[1] - a[1]).map(([id, count]) => (
              <button
                key={id}
                type="button"
                aria-pressed={chosen === id}
                onClick={() => setKind(chosen === id ? null : id)}
                className={`flex min-h-[44px] items-center gap-2.5 border-b-2 text-left text-[13px] font-semibold leading-snug transition-colors duration-200 ${chosen === id ? 'border-sand text-foam' : 'border-transparent text-mist hover:text-foam'}`}
              >
                <KindPicture kind={id} className="h-6 w-10" />
                <span className="tabular text-lg font-extrabold text-foam">{count}</span>
                {kindName(id)}
              </button>
            ))}
          </div>
        </Row>
      )}
      <h2 className="sr-only">{say('Reports', 'রিপোর্ট')}</h2>
      <ol>
        {shown.map((report) => {
          const day = longDate(seenAt(report));
          const newDay = day !== lastDay;
          lastDay = day;
          return (
            <li key={report.id} id={entryId(report)} tabIndex={-1} onMouseEnter={() => onPoint(report.id)} onMouseLeave={() => onPoint(null)} onFocus={() => onPoint(report.id)} onBlur={() => onPoint(null)} className="group scroll-mt-28 rounded-lg">
              <Row className="group-[:not(:first-child)]:pt-9" margin={newDay ? <MarginDate text={day} /> : <span className="sr-only">{day}</span>}>
                <div className="border-b border-hair pb-9 group-last:border-0 group-last:pb-0">
                  <ReportEntry report={report} official={official} onReviewed={reloadObservations} />
                </div>
              </Row>
            </li>
          );
        })}
      </ol>
      {(sorted.length > shown.length || observations.length >= MOST) && (
        <Row>
          {sorted.length > shown.length && (
            <button type="button" onClick={() => setAll(true)} className="btn btn-quiet">
              {say(`Show all ${sorted.length}`, `সব ${sorted.length}টি দেখুন`)}
            </button>
          )}
          {observations.length >= MOST && <p className="mt-2 text-xs text-haze">{say(`Only the latest ${MOST} reports of this place are listed.`, `এই এলাকার শুধু সর্বশেষ ${MOST}টি রিপোর্ট দেখানো হচ্ছে।`)}</p>}
        </Row>
      )}
    </div>
  );
}
