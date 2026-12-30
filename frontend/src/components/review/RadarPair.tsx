import { useEffect, useState } from 'react';
import { api } from '../../api/client';
import { say } from '../../i18n/localise';
import { dhakaIsoDate, longDate } from '../../utils/format';
import type { Bounds } from '../compare/projection.ts';
import { Field } from '../ui/Field';
import { Nothing, Problem, Waiting } from '../ui/Notes';
import { RADAR, RADAR_GAP_DAYS, radarFor, samePath, suggestRadar, timeOf, type CatalogScene } from './scenes.ts';

export interface RadarChoice {
  on: boolean;
  before: CatalogScene | null;
  after: CatalogScene | null;
}
interface Props {
  regionId: string;
  place: Bounds;
  before: CatalogScene;
  after: CatalogScene;
  value: RadarChoice;
  onChange: (next: RadarChoice) => void;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Radar pictures of nearly the same two days, to look at the photos with a second kind of eye. */
export function RadarPair({ regionId, place, before, after, value, onChange }: Props) {
  const [found, setFound] = useState<{ state: 'idle' | 'loading' } | { state: 'error'; message: string } | { state: 'ready'; before: CatalogScene[]; after: CatalogScene[] }>({ state: 'idle' });
  const [tries, setTries] = useState(0);
  const { on } = value;
  useEffect(() => {
    if (!on) return;
    let gone = false;
    const around = async (photo: CatalogScene) => {
      const day = (shift: number) => dhakaIsoDate(new Date(timeOf(photo) + shift * DAY).toISOString());
      const answer = await api.searchScenes({ region_id: regionId, collection: RADAR, start: day(-RADAR_GAP_DAYS), end: day(RADAR_GAP_DAYS), limit: 40 });
      return radarFor(photo, (answer.scenes || []) as CatalogScene[]);
    };
    setFound({ state: 'loading' });
    Promise.all([around(before), around(after)]).then(
      ([first, second]) => {
        if (gone) return;
        setFound({ state: 'ready', before: first, after: second });
        onChange({ on: true, ...suggestRadar(first, second, place) });
      },
      (error) => !gone && setFound({ state: 'error', message: error instanceof Error ? error.message : String(error) }),
    );
    return () => {
      gone = true;
    };
    // the two photos never change while this is mounted (see its key)
  }, [on, tries]);

  const both = found.state === 'ready' && found.before.length > 0 && found.after.length > 0;
  return (
    <div className="mt-8 border-t border-hair pt-5">
      <label className="flex w-fit cursor-pointer items-start gap-3.5">
        <input type="checkbox" checked={on} onChange={(e) => onChange({ on: e.target.checked, before: null, after: null })} className="mt-0.5 h-5 w-5 accent-accent" />
        <span>
          <span className="block text-sm font-bold text-foam">{say('Add radar pictures of the same days', 'একই দিনের রাডার ছবিও নিন')}</span>
          <span className="mt-0.5 block text-sm leading-relaxed text-mist">{say('Radar notices new buildings and hard ground that a photo can miss.', 'নতুন স্থাপনা ও শক্ত মাটি রাডারে ধরা পড়ে, যা ছবিতে চোখ এড়াতে পারে।')}</span>
        </span>
      </label>
      {on && (
        <div className="mt-4 sm:pl-[34px]">
          {found.state === 'loading' && <Waiting>{say('Looking for radar pictures within five days…', 'পাঁচ দিনের মধ্যের রাডার ছবি খোঁজা হচ্ছে…')}</Waiting>}
          {found.state === 'error' && <Problem message={found.message} onRetry={() => setTries((n) => n + 1)} />}
          {found.state === 'ready' && !both && (
            <Nothing title={say('No radar picture within five days of both photos.', 'দুটি ছবিরই পাঁচ দিনের মধ্যে কোনো রাডার ছবি নেই।')}>{say('Leave radar out, or choose other photos.', 'রাডার বাদ দিন, অথবা অন্য ছবি বাছুন।')}</Nothing>
          )}
          {found.state === 'ready' && both && (
            <div className="grid max-w-2xl gap-4 sm:grid-cols-2">
              {(['before', 'after'] as const).map((side) => (
                <Field key={side} label={side === 'before' ? say('Radar for the earlier picture', 'আগের ছবির রাডার') : say('Radar for the later picture', 'পরের ছবির রাডার')}>
                  {(ids) => (
                    <select {...ids} className="control" value={value[side]?.id ?? ''} onChange={(e) => onChange({ ...value, [side]: found[side].find((s) => s.id === e.target.value) ?? null })}>
                      {!value[side] && <option value="">{say('Choose one', 'একটি বাছুন')}</option>}
                      {found[side].map((s) => (
                        <option key={s.id} value={s.id}>
                          {longDate(s.datetime)}, {clock(s.datetime)}, {apart(s, side === 'before' ? before : after)}
                        </option>
                      ))}
                    </select>
                  )}
                </Field>
              ))}
              {value.before && value.after && !samePath(value.before, value.after) && <p className="text-sm leading-relaxed text-place-text sm:col-span-2">{otherPath()}</p>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Said wherever two radar pictures from different paths are laid side by side. */
export const otherPath = () =>
  say('These two radar pictures were taken from different paths, at different times of day. The same bank can look different although nothing changed. Two pictures from the same time of day compare better.', 'এই দুটি রাডার ছবি আলাদা পথ থেকে, দিনের আলাদা সময়ে তোলা। কিছু না বদলালেও একই তীর আলাদা দেখাতে পারে। দিনের একই সময়ের দুটি ছবি ভালো মেলে।');

const clock = (value: string) => new Intl.DateTimeFormat(say('en-GB', 'bn-BD'), { timeZone: 'Asia/Dhaka', hour: '2-digit', minute: '2-digit' }).format(new Date(value));
const apart = (radar: CatalogScene, photo: CatalogScene): string => {
  const hours = Math.round(Math.abs(timeOf(radar) - timeOf(photo)) / HOUR);
  if (hours < 24) return say(`${hours} ${hours === 1 ? 'hour' : 'hours'} away`, `${hours} ঘণ্টা দূরে`);
  const days = Math.round(hours / 24);
  return say(`${days} ${days === 1 ? 'day' : 'days'} away`, `${days} দিন দূরে`);
};
