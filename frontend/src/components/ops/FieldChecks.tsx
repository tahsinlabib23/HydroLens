import { useState } from 'react';
import { MapPin } from 'lucide-react';
import { api } from '../../api/client';
import { say } from '../../i18n/localise';
import { useRemote } from '../../state/useRemote';
import { useWorkspace } from '../../state/Workspace';
import { dhakaIsoDate, longDate } from '../../utils/format';
import { useSending } from '../account/useSending';
import { changeDesk, NO_VISIT, useDesk, type VisitDraft } from './deskStore.ts';
import { Field } from '../ui/Field';
import { Nothing, WhenReady } from '../ui/Notes';

/** What was found at the spots of a printed check sheet. Everyone sees only the counts. */
export function FieldChecks() {
  const { lang, goTo, showWarning } = useWorkspace();
  const score = useRemote('field-score', api.getFieldScore);
  const visits = useRemote('field-checks', api.getFieldChecks);
  const { busy, error, send } = useSending();
  const today = dhakaIsoDate(new Date().toISOString());
  // kept on the desk: a look at the map, another tab or a login that ran out must not lose it
  const { code, spot, outcome, note, day: chosenDay } = useDesk().visit;
  const day = chosenDay || today;
  const write = (part: Partial<VisitDraft>) => changeDesk(({ visit }) => ({ visit: { ...visit, ...part } }));
  const [saved, setSaved] = useState<string | null>(null);

  const find = () =>
    void send(async () => {
      const wanted = code.trim().toUpperCase();
      setSaved(null);
      // what was written about one spot does not belong to the next
      if (wanted !== spot?.code) write({ ...NO_VISIT, code, day: chosenDay }); // but one round of visits is often one day
      const found = await api.getFieldSpot(wanted);
      write({ spot: found });
    });
  const save = () =>
    void send(async () => {
      if (!spot || !outcome) return;
      await api.addFieldCheck({ code: spot.code, outcome, checked_on: day, note: note.trim() || null });
      setSaved(spot.code);
      changeDesk({ visit: { ...NO_VISIT, day: chosenDay } });
      score.reload();
      visits.reload();
    });

  return (
    <div className="mx-auto grid max-w-[1240px] gap-x-16 gap-y-12 px-5 pt-9 sm:px-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)]">
      <section aria-labelledby="visits-title" className="min-w-0">
        <h2 id="visits-title" className="text-[26px] font-extrabold leading-[1.15] tracking-[-0.02em] text-foam sm:text-[32px]">
          {say('What was found on the ground', 'মাঠে গিয়ে কী পাওয়া গেছে')}
        </h2>
        <p className="mt-2 max-w-xl text-[15px] leading-relaxed text-mist">
          {say('Print a check sheet under “Find my area”, visit the spots, then enter each code here.', '“আমার এলাকা” পাতা থেকে কাগজ ছাপান, জায়গাগুলো দেখুন, তারপর প্রতিটি কোড এখানে লিখুন।')}{' '}
          <button type="button" onClick={() => goTo('area')} className="btn-text inline">
            {say('Get a sheet', 'কাগজ নিন')}
          </button>
        </p>
        {score.data && <p className="mt-3 text-[15px] font-semibold text-sand">{score.data.text[lang]}</p>}

        <form
          className="desk-rule mt-8 flex flex-wrap items-end gap-2.5 pt-6"
          onSubmit={(e) => {
            e.preventDefault();
            find();
          }}
        >
          <Field label={say('Code from the sheet', 'কাগজের কোড')} className="min-w-[180px] max-w-xs flex-1">
            {(ids) => <input {...ids} value={code} onChange={(e) => write({ code: e.target.value })} required maxLength={16} placeholder="B-7K3PQX" autoComplete="off" spellCheck={false} className="control font-mono uppercase" />}
          </Field>
          <button type="submit" disabled={busy} className={`btn ${spot ? 'btn-quiet' : 'btn-primary'}`}>
            {say('Find the spot', 'জায়গাটি খুঁজুন')}
          </button>
        </form>
        {error && (
          <p role="alert" className="mt-4 border-l-2 border-loss py-0.5 pl-3.5 text-sm leading-relaxed text-foam">
            {error}
          </p>
        )}
        <p role="status" className={saved ? 'mt-4 text-sm font-semibold text-leaf' : 'sr-only'}>
          {saved && say(`Saved: ${saved}. Thank you.`, `রাখা হয়েছে: ${saved}। ধন্যবাদ।`)}
        </p>

        {spot && (
          <form
            className="swap-in mt-7"
            onSubmit={(e) => {
              e.preventDefault();
              save();
            }}
          >
            <div className="border-l-2 border-sand pl-4">
              <h3 className="text-lg font-bold leading-snug text-foam">{spot[`name_${lang}`]}</h3>
              <p className="mt-1 text-sm leading-relaxed text-mist">
                {spot[`where_${lang}`]}
                <br />
                {spot[`why_${lang}`]}
              </p>
              <button type="button" onClick={() => showWarning(spot.kind, spot.lat, spot.lon, spot.site)} className="btn btn-sm btn-quiet mt-2.5 !min-h-[40px]">
                <MapPin className="h-4 w-4" aria-hidden="true" />
                {say('On the map', 'মানচিত্রে')}
              </button>
            </div>
            <fieldset className="mt-6">
              <legend className="field-label">{say('What did you find?', 'কী দেখলেন?')}</legend>
              {spot.outcomes.map((o) => (
                <label key={o.id} className={`flex min-h-[48px] cursor-pointer items-center gap-3.5 border-b px-1 py-2 text-[15px] transition-colors ${outcome === o.id ? 'border-sand bg-sand-soft text-foam' : 'border-hair text-mist hover:text-foam'}`}>
                  <input type="radio" name="outcome" required checked={outcome === o.id} onChange={() => write({ outcome: o.id })} className="h-5 w-5 shrink-0 accent-accent" />
                  {o[lang]}
                </label>
              ))}
            </fieldset>
            <div className="mt-6 grid gap-5 sm:grid-cols-[190px_minmax(0,1fr)]">
              <Field label={say('Date of the visit', 'দেখার তারিখ')}>{(ids) => <input {...ids} type="date" required value={day} max={today} onChange={(e) => write({ day: e.target.value })} className="control" />}</Field>
              <Field label={say('Note', 'মন্তব্য')} optional={say('only officials see it', 'শুধু কর্মকর্তারা দেখেন')}>
                {(ids) => <input {...ids} value={note} maxLength={500} onChange={(e) => write({ note: e.target.value })} className="control" />}
              </Field>
            </div>
            <button type="submit" disabled={busy || !outcome} className="btn btn-primary mt-6">
              {busy ? say('Saving…', 'রাখা হচ্ছে…') : say('Save', 'রাখুন')}
            </button>
          </form>
        )}
      </section>

      <section aria-labelledby="latest-visits">
        <h2 id="latest-visits" className="border-b-2 border-sand-deep pb-2.5 text-xl font-extrabold tracking-[-0.01em] text-foam">
          {say('Latest visits', 'সাম্প্রতিক দেখা')}
        </h2>
        <WhenReady of={visits}>
          {(rows) =>
            rows.length ? (
              <ol>
                {rows.map((row) => (
                  <li key={row.id} className="border-b border-hair py-3.5 text-sm leading-relaxed">
                    <p className="tabular text-xs text-haze">
                      <span translate="no" className="font-mono font-semibold text-sand">{row.spot_code}</span>, {longDate(row.checked_on)}, {row.actor_name}
                    </p>
                    <p className="font-semibold text-foam">{row[`outcome_${lang}`]}</p>
                    {row.note && <p className="break-words text-mist">{row.note}</p>}
                  </li>
                ))}
              </ol>
            ) : (
              <Nothing className="mt-5" title={say('No visits written down yet.', 'এখনো কোনো দেখার কথা লেখা হয়নি।')} />
            )
          }
        </WhenReady>
      </section>
    </div>
  );
}
