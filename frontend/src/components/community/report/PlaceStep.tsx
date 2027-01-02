import { useId, useState } from 'react';
import { Crosshair, LocateFixed, Trash2 } from 'lucide-react';
import { say } from '../../../i18n/localise';
import { useWorkspace } from '../../../state/Workspace';
import { Field } from '../../ui/Field';
import { Waiting } from '../../ui/Notes';
import { SpotPicture } from '../SpotPicture';
import { placeAround, splitPair, type Draft, type Spot } from './draft';
import { useGps } from './useGps';

/** Which watched place the report goes to. On the opening screens the screen behind stays where it is. */
function PlaceChoice({ onPick }: { onPick: (id: string) => void }) {
  const { placeOptions, activeRegionId } = useWorkspace();
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="field-label">
        {say('Which watched place is it near?', 'এটি কোন এলাকার কাছে?')}
      </label>
      <select id={id} value={activeRegionId || ''} onChange={(e) => onPick(e.target.value)} className="control">
        {placeOptions.map((o) => (
          <option key={o.region.id} value={o.region.id}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export function PlaceStep({ draft, spot, error, edit, movePlace }: { draft: Draft; spot: Spot; error?: string | null; edit: (part: Partial<Draft>) => void; movePlace: (id: string) => void }) {
  const { regions, activeRegion, startDrawing } = useWorkspace();
  const [typing, setTyping] = useState(spot.state === 'unfinished' || spot.state === 'abroad');
  const gps = useGps(({ lat, lng, accuracyM }) => edit({ lat: lat.toFixed(6), lng: lng.toFixed(6), accuracyM }));
  const clear = () => edit({ lat: '', lng: '', accuracyM: null });
  const type = (key: 'lat' | 'lng', value: string) => {
    const pair = splitPair(value);
    edit(pair ? { lat: pair[0], lng: pair[1], accuracyM: null } : { [key]: value, accuracyM: null });
  };
  const at = spot.state === 'good' || spot.state === 'far' ? spot.at : null;
  const better = spot.state === 'far' ? placeAround(regions, spot.at) : undefined;

  return (
    <div className="space-y-4">
      <PlaceChoice onPick={movePlace} />

      {at && (
        <div>
          <SpotPicture at={at} accuracyM={draft.accuracyM} scale className="aspect-[16/9] rounded-xl" />
          <div className="mt-2 flex items-center justify-between gap-3 text-xs text-mist">
            <span className="tabular min-w-0">
              {at[0].toFixed(5)}, {at[1].toFixed(5)}
              <span className="block text-haze">
                {draft.accuracyM != null ? say(`from the phone, within about ${draft.accuracyM}\u00a0m`, `ফোন থেকে, ভুল হতে পারে প্রায় ${draft.accuracyM} মিটার`) : say('from the map or typed', 'মানচিত্র থেকে বা লিখে দেওয়া')}
              </span>
            </span>
            <button type="button" onClick={clear} className="btn btn-sm btn-quiet !min-h-[40px] shrink-0">
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              {say('Remove', 'বাদ দিন')}
            </button>
          </div>
        </div>
      )}

      {spot.state === 'far' && (
        <div role="alert" className="rounded-xl bg-place-soft p-3.5 text-[13px] leading-relaxed text-foam">
          <p>
            {say(
              `This spot is about ${Math.max(1, Math.round(spot.km))} km outside ${activeRegion?.label}. A report can only hold a spot near the place it goes to.`,
              `জায়গাটি ${activeRegion?.label} এলাকার প্রায় ${Math.max(1, Math.round(spot.km))} কিমি বাইরে। রিপোর্ট যে এলাকায় যায়, শুধু তার কাছের জায়গাই দেওয়া যায়।`,
            )}
          </p>
          {better ? (
            <button type="button" onClick={() => movePlace(better.id)} className="btn btn-sm btn-light mt-2.5 !min-h-[40px]">
              {say(`Send it to ${better.label}`, `${better.label} এলাকায় পাঠান`)}
            </button>
          ) : (
            <p className="mt-1.5 text-mist">
              {say('No watched place is near it yet. Remove the spot and describe the place in step 3.', 'এর কাছে এখনো কোনো পর্যবেক্ষণের এলাকা নেই। জায়গাটি বাদ দিন, আর ৩ নম্বর ধাপে জায়গার বর্ণনা লিখুন।')}
            </p>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="text-[13px] font-semibold leading-snug text-loss-text">
          {error}
        </p>
      )}

      {gps.looking && <Waiting>{say('The phone is looking for your position…', 'ফোন আপনার অবস্থান খুঁজছে…')}</Waiting>}
      <div className="grid gap-2 min-[400px]:grid-cols-2">
        {gps.looking ? (
          <button type="button" onClick={gps.cancel} className="btn btn-quiet !px-3">
            {say('Stop looking', 'খোঁজা বন্ধ করুন')}
          </button>
        ) : (
          <button type="button" onClick={gps.ask} className={`btn !px-3 ${at ? 'btn-quiet' : 'btn-light'}`}>
            <LocateFixed className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
            {at ? say('Find me again', 'আবার খুঁজুন') : say('I am standing here', 'আমি এখানেই আছি')}
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            if (gps.looking) gps.cancel();
            startDrawing('report-point');
          }}
          className="btn btn-quiet !px-3"
        >
          <Crosshair className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
          {say('Press on the map', 'মানচিত্রে দেখান')}
        </button>
      </div>
      {gps.trouble && (
        <p role="alert" className="text-[13px] font-semibold leading-snug text-loss-text">
          {gps.trouble}
        </p>
      )}

      <div>
        <button type="button" aria-expanded={typing} onClick={() => setTyping(!typing)} className="min-h-[40px] text-[13px] font-semibold text-accent-text underline decoration-accent/50 underline-offset-4 hover:text-foam">
          {say('Type the coordinates', 'স্থানাঙ্ক লিখে দিন')}
        </button>
        {typing && (
          <>
            <div className="mt-1.5 grid grid-cols-2 gap-2">
              <Field label={say('Latitude', 'অক্ষাংশ')}>
                {(ids) => <input {...ids} inputMode="decimal" autoComplete="off" value={draft.lat} onChange={(e) => type('lat', e.target.value)} placeholder="24.86" className="control tabular" />}
              </Field>
              <Field label={say('Longitude', 'দ্রাঘিমাংশ')}>
                {(ids) => <input {...ids} inputMode="decimal" autoComplete="off" value={draft.lng} onChange={(e) => type('lng', e.target.value)} placeholder="89.60" className="control tabular" />}
              </Field>
            </div>
            {(spot.state === 'unfinished' || spot.state === 'abroad') && (
              <p className="mt-2 text-[13px] leading-snug text-place-text">
                {spot.state === 'unfinished'
                  ? say('Both numbers are needed, like 24.86 and 89.60.', 'দুটি সংখ্যাই লাগবে, যেমন ২৪.৮৬ ও ৮৯.৬০।')
                  : say('That spot is not in Bangladesh. Latitude is 20 to 27, longitude 88 to 93.', 'জায়গাটি বাংলাদেশে নয়। অক্ষাংশ ২০ থেকে ২৭, দ্রাঘিমাংশ ৮৮ থেকে ৯৩।')}
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
