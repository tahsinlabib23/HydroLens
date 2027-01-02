import { useEffect, useRef, useState } from 'react';
import { MapPin, PenTool } from 'lucide-react';
import { api, ApiError, rawReason } from '../../../api/client';
import { say } from '../../../i18n/localise';
import { useWorkspace } from '../../../state/Workspace';
import type { LngLat } from '../../../state/useMapDrawing';
import { useCan } from '../../../utils/session';
import { Field } from '../../ui/Field';
import { pointOf } from '../ground';
import { Row, SectionTitle } from './Page';
import { RecordFile } from './RecordFile';

const LEAST_CORNERS = 3;
const ZONE_VIEW_ZOOM = 13;

/** The first code of the form C-01, C-02 … that is still free. */
function freeCode(taken: string[]): string {
  for (let n = 1; ; n++) {
    const code = `C-${String(n).padStart(2, '0')}`;
    if (!taken.includes(code)) return code;
  }
}

function whyNot(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const said = rawReason(error);
  if (error instanceof ApiError && error.status === 409) return say('This code is already used here. Choose another one.', 'এই কোড এখানে আগে থেকেই আছে। অন্য একটি দিন।');
  if (/envelope/i.test(said)) return say('The zone reaches too far outside this place. Draw it again, closer in.', 'এলাকাটি এই জায়গার অনেক বাইরে চলে গেছে। আরও ভেতরে আবার আঁকুন।');
  if (/valid|intersect/i.test(said)) return say('The lines of the zone cross each other. Draw the corners again, one after another.', 'এলাকার রেখাগুলো একটি আরেকটিকে কেটেছে। কোণগুলো একের পর এক আবার আঁকুন।');
  return message;
}

/** What was typed for each place: drawing the outline again leaves this screen for the map. */
const typed = new Map<string, { code: string; label: string }>();

/** The form that waits for the outline drawn on the map. */
function NewZone({ corners, taken }: { corners: LngLat[]; taken: string[] }) {
  const { activeRegion, setMicrozone, reloadMicrozones, showLayer, startDrawing } = useWorkspace();
  const placeId = activeRegion?.id ?? '';
  const [code, setCode] = useState(() => typed.get(placeId)?.code ?? freeCode(taken));
  const [label, setLabel] = useState(() => typed.get(placeId)?.label ?? '');
  const write = (next: { code: string; label: string }) => {
    typed.set(placeId, next);
    setCode(next.code);
    setLabel(next.label);
  };
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const drawn = corners.length >= LEAST_CORNERS;

  const save = async () => {
    if (!activeRegion || !drawn || busy) return;
    setBusy(true);
    setResult(null);
    try {
      await api.saveMicrozones(activeRegion.id, {
        type: 'FeatureCollection',
        properties: { source_name: 'Operator interactive map draw', source_license: 'Operator-supplied unverified reference' },
        features: [
          {
            type: 'Feature',
            properties: { zone_code: code.trim(), label: label.trim() || say('Watch zone', 'নজরদারি এলাকা') },
            geometry: { type: 'Polygon', coordinates: [[...corners, corners[0]]] },
          },
        ],
      });
      setResult({ ok: true, text: say(`Watch zone ${code.trim()} is saved for ${activeRegion.label}.`, `${activeRegion.label}: নজরদারি এলাকা ${code.trim()} সংরক্ষণ হয়েছে।`) });
      setCode(freeCode([...taken, code.trim()]));
      setLabel('');
      typed.delete(placeId);
      setMicrozone([]);
      reloadMicrozones();
      showLayer('microzones', true);
    } catch (error) {
      setResult({ ok: false, text: whyNot(error) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-7">
      {!drawn ? (
        <button type="button" onClick={() => startDrawing('microzone')} className="btn btn-light">
          <PenTool className="h-[18px] w-[18px]" aria-hidden="true" />
          {say('Draw a zone on the map', 'মানচিত্রে এলাকা আঁকুন')}
        </button>
      ) : (
        <form
          className="max-w-xl"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <p className="mb-4 text-sm font-semibold text-foam">
            {say(`Your outline has ${corners.length} corners. Give it a code and a name.`, `আপনার আঁকা এলাকায় ${corners.length}টি কোণ আছে। একটি কোড ও নাম দিন।`)}
          </p>
          <div className="grid gap-3 sm:grid-cols-[130px_1fr]">
            <Field label={say('Code', 'কোড')}>{(ids) => <input {...ids} required maxLength={80} value={code} onChange={(e) => write({ code: e.target.value, label })} className="control" />}</Field>
            <Field label={say('Name', 'নাম')} optional={say('optional', 'ঐচ্ছিক')}>
              {(ids) => <input {...ids} maxLength={200} value={label} onChange={(e) => write({ code, label: e.target.value })} placeholder={say('North bank, by the school', 'উত্তর পাড়, স্কুলের পাশে')} className="control" />}
            </Field>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="submit" disabled={busy || !code.trim()} className="btn btn-primary">
              {busy ? say('Saving…', 'সংরক্ষণ হচ্ছে…') : say('Save the zone', 'এলাকা সংরক্ষণ করুন')}
            </button>
            <button type="button" disabled={busy} onClick={() => startDrawing('microzone')} className="btn btn-quiet">
              {say('Draw again', 'আবার আঁকুন')}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                typed.delete(placeId);
                setCode(freeCode(taken));
                setLabel('');
                setMicrozone([]);
              }}
              className="btn btn-quiet">
              {say('Discard', 'বাতিল')}
            </button>
          </div>
        </form>
      )}
      {result && (
        <p role={result.ok ? 'status' : 'alert'} className={`mt-3 text-sm leading-relaxed ${result.ok ? 'text-leaf' : 'text-loss-text'}`}>
          {result.text}
        </p>
      )}
    </div>
  );
}

export function WatchZones() {
  const { activeRegion, microzones, layerState, reloadMicrozones, drawings, showLayer, showOnMap } = useWorkspace();
  const official = useCan('upazila_reviewer');
  const section = useRef<HTMLElement>(null);
  const zones = microzones?.features || [];
  const fresh = drawings.microzone.length > 0;
  const failed = layerState.microzones === 'error' || layerState.microzones === 'missing';

  // back from the map with an outline: the form that names it is what the official wants next
  useEffect(() => {
    if (!fresh) return;
    const frame = requestAnimationFrame(() => section.current?.scrollIntoView({ block: 'center' }));
    return () => cancelAnimationFrame(frame);
  }, [fresh]);

  if (!activeRegion) return null;
  return (
    <section ref={section} aria-labelledby="zones-title" className="scroll-mt-28 pb-16">
      <Row>
        <div id="zones-title">
          <SectionTitle
            intro={say(
              'Stretches of bank or canal that officials want to keep an eye on. A report made inside a zone gets its code. The outlines are drawn by hand: they are not land boundaries.',
              'পাড় বা খালের যেসব অংশে কর্মকর্তারা নজর রাখতে চান। কোনো এলাকার ভেতর থেকে রিপোর্ট এলে তাতে এলাকার কোড বসে। এগুলো হাতে আঁকা, জমির সীমানা নয়।',
            )}
          >
            {say('Watch zones', 'নজরদারি এলাকা')}
          </SectionTitle>
        </div>
      </Row>
      <ul className="mt-6">
        {zones.map((zone, i) => {
          const p = zone.properties || {};
          const at = pointOf(zone.geometry);
          return (
            <li key={p.id || i}>
              <Row className="items-baseline" margin={<span className="break-words text-sm font-extrabold text-sand sm:text-base">{p.zone_code}</span>}>
                <div className="flex flex-wrap items-baseline justify-between gap-x-6 border-b border-hair py-3">
                  <p className="min-w-0 text-base font-semibold leading-snug text-foam">
                    {p.label}
                    {p.landmark && <span className="block text-[13px] font-normal text-mist">{p.landmark}</span>}
                  </p>
                  {at && (
                    <button
                      type="button"
                      onClick={() => {
                        showLayer('microzones', true);
                        showOnMap(at[1], at[0], ZONE_VIEW_ZOOM);
                      }}
                      className="inline-flex min-h-[40px] items-center gap-1.5 text-[13px] font-semibold text-accent-text hover:text-foam"
                    >
                      <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                      {say('Show on the map', 'মানচিত্রে দেখুন')}
                    </button>
                  )}
                </div>
              </Row>
            </li>
          );
        })}
      </ul>
      <Row>
        {zones.length === 0 && (
          <p className="text-sm leading-relaxed text-foam">
            {failed ? say('The watch zones could not be loaded.', 'নজরদারি এলাকাগুলো আনা যায়নি।') : microzones ? say('No zone has been drawn for this place yet.', 'এই জায়গার জন্য এখনো কোনো এলাকা আঁকা হয়নি।') : say('Loading the zones…', 'এলাকাগুলো আনা হচ্ছে…')}
            {failed && (
              <button type="button" onClick={reloadMicrozones} className="btn btn-sm btn-quiet ml-3">
                {say('Try again', 'আবার চেষ্টা করুন')}
              </button>
            )}
          </p>
        )}
        {official ? (
          <>
            <NewZone key={activeRegion.id} corners={drawings.microzone} taken={zones.map((z) => String(z.properties?.zone_code || ''))} />
            <div className="mt-5">
              <RecordFile
                key={activeRegion.id}
                onUnsure={reloadMicrozones}
                template={api.fileUrl.microzoneTemplate(activeRegion.id)}
                name={say('zones', 'এলাকা')}
                onFile={async (collection) => {
                  const saved = await api.saveMicrozones(activeRegion.id, collection);
                  reloadMicrozones();
                  showLayer('microzones', true);
                  const count = saved?.zones?.length || 0;
                  return say(`${count} zones saved.`, `${count}টি এলাকা সংরক্ষণ হয়েছে।`);
                }}
              />
            </div>
          </>
        ) : (
          <p className="mt-3 text-[13px] text-haze">{say('Officials who check reports can draw zones after logging in.', 'যে কর্মকর্তারা রিপোর্ট যাচাই করেন, তাঁরা লগইন করে এলাকা আঁকতে পারেন।')}</p>
        )}
      </Row>
    </section>
  );
}
