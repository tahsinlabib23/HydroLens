import { say } from '../../i18n/localise';
import { dhakaIsoDate } from '../../utils/format';
import { Field } from '../ui/Field';
import { monthsBefore } from './scenes.ts';

export interface Period {
  start: string;
  end: string;
}

export const today = () => dhakaIsoDate(new Date().toISOString());
/** The last twelve months: the same season comes round once, so a fair pair can be found. */
export const lastMonths = (months: number): Period => ({ start: monthsBefore(today(), months), end: today() });

export const periodError = ({ start, end }: Period): string | null => {
  if (!start || !end) return say('Choose both days.', 'দুটি দিনই বেছে নিন।');
  if (start >= end) return say('The first day must come before the last day.', 'শুরুর দিন শেষ দিনের আগে হতে হবে।');
  if (start > today()) return say('The period cannot begin in the future.', 'সময় ভবিষ্যতে শুরু হতে পারে না।');
  return null;
};

const SPANS = [6, 12, 24];

/** First and last day, with the usual lengths one press away. */
export function PeriodFields({ value, onChange, disabled }: { value: Period; onChange: (next: Period) => void; disabled?: boolean }) {
  const error = periodError(value);
  return (
    <div>
      <div className="grid grid-cols-2 gap-3 max-[380px]:grid-cols-1">
        <Field label={say('From', 'শুরু')}>
          {(ids) => <input {...ids} type="date" className="control tabular !px-3" value={value.start} max={value.end || today()} disabled={disabled} onChange={(e) => onChange({ ...value, start: e.target.value })} />}
        </Field>
        <Field label={say('To', 'শেষ')}>
          {(ids) => <input {...ids} type="date" className="control tabular !px-3" value={value.end} max={today()} disabled={disabled} onChange={(e) => onChange({ ...value, end: e.target.value })} />}
        </Field>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-xs text-loss-text">
          {error}
        </p>
      )}
      <div className="mt-2 flex flex-wrap gap-x-5">
        {SPANS.map((months) => {
          const span = lastMonths(months);
          const on = span.start === value.start && span.end === value.end;
          return (
            <button key={months} type="button" aria-pressed={on} disabled={disabled} onClick={() => onChange(span)} className={`min-h-[40px] text-xs font-semibold ${on ? 'text-foam underline decoration-accent decoration-2 underline-offset-[6px]' : 'text-mist hover:text-foam'}`}>
              {months === 6 ? say('Last 6 months', 'গত ৬ মাস') : months === 12 ? say('Last year', 'গত এক বছর') : say('Last 2 years', 'গত ২ বছর')}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Pictures with more cloud than this are left out. */
export function CloudLimit({ value, onChange, disabled }: { value: number; onChange: (next: number) => void; disabled?: boolean }) {
  return (
    <Field label={say(`At most ${value}% cloud in the picture`, `ছবিতে সর্বোচ্চ ${value}% মেঘ`)} hint={say('Counted over the whole picture, more than 100 km wide. Your place may be clear in a cloudy one.', 'পুরো ছবির হিসাব, যা ১০০ কিলোমিটারের বেশি চওড়া। মেঘলা ছবিতেও আপনার এলাকা পরিষ্কার থাকতে পারে।')}>
      {(ids) => (
        <input {...ids} type="range" className="slider" min={5} max={100} step={5} value={value} disabled={disabled} aria-valuetext={`${value}%`} onChange={(e) => onChange(Number(e.target.value))} style={{ '--fill': `${((value - 5) / 95) * 100}%` } as React.CSSProperties} />
      )}
    </Field>
  );
}
