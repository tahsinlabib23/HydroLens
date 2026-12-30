import type { ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { say } from '../../i18n/localise';
import { LegendMark } from '../map/workspace/LegendMark';
import { kindName as changeName, LOSS_AND_GAIN } from '../map/workspace/spotLook';
import { MAP_COLOURS } from '../map/layerCatalog';
import { Choice } from '../ui/Choice';
import { gradientOf, RADAR_STOPS, WATER_STOPS } from './palette.ts';
import { isRadar } from './scenePhotos';
import type { Pictures } from './usePictures';
import { aboutPicture, kindName } from './words';

export function KindChoice({ pictures, className = '' }: { pictures: Pictures; className?: string }) {
  const { kinds, kind, setKind, sides } = pictures;
  if (kinds.length < 2) return null;
  return (
    <Choice
      label={say('Kind of picture', 'ছবির ধরন')}
      size="small"
      value={kind}
      options={kinds.map((value) => ({ value, label: kindName(value, isRadar(sides?.before) && !kinds.includes('water')) }))}
      onChange={setKind}
      className={className}
    />
  );
}

export interface ChangeSteps {
  count: number;
  /** number of the open change, from 0, or -1 */
  at: number;
  go: (to: number) => void;
}

/** What the colours mean, how fine the picture is, and the marks on top. */
export function PictureKey({ pictures, marks, onMarks, steps, radarHelped, wide = false }: { pictures: Pictures; radarHelped: boolean; marks: boolean; onMarks: (on: boolean) => void; steps: ChangeSteps; wide?: boolean }) {
  const { shown, sides, pair } = pictures;
  const metres = (pair?.before ?? pair?.after)?.metres ?? null;
  // where cloud hid the ground, a check that also used radar compared the radar echo instead
  const cloud = shown === 'photo' ? say('The satellite has no picture here', 'এখানে স্যাটেলাইটের ছবি নেই') : radarHelped ? say('Cloud: only the radar could compare here', 'মেঘ: এখানে শুধু রাডার তুলনা করতে পেরেছে') : say('Not compared: cloud or no picture', 'তুলনা হয়নি: মেঘ বা ছবি নেই');
  return (
    <div className={wide ? 'grid gap-x-10 gap-y-4 md:grid-cols-2' : 'flex flex-col gap-3'}>
      {pair && (
        <div>
          {(shown === 'water' || shown === 'both') && (
            <Ramp stops={gradientOf(WATER_STOPS)} words={[say('Plants', 'গাছপালা'), say('Sand, bare ground', 'বালু, খালি জমি'), say('Shallow', 'অগভীর'), say('Deep water', 'গভীর পানি')]} />
          )}
          {(shown === 'radar' || shown === 'both') && (
            <Ramp stops={gradientOf(RADAR_STOPS)} words={[say('Calm water', 'শান্ত পানি'), say('Fields', 'জমি'), say('Buildings, rough ground', 'ভবন, উঁচু-নিচু জমি')]} />
          )}
          <p className="text-2xs leading-[1.5] text-mist">{aboutPicture(shown, sides, metres)}</p>
        </div>
      )}
      <div className={wide || !pair ? '' : 'border-t border-hair pt-2.5'}>
        <label className="flex min-h-[32px] cursor-pointer items-center justify-between gap-3 text-[13px] font-semibold text-foam max-[720px]:min-h-[44px]">
          {say('Marked changes', 'চিহ্নিত বদল')}
          <Switch on={marks} onChange={onMarks} />
        </label>
        <ul className={`mt-1 space-y-1 text-2xs text-mist transition-opacity duration-300 ${marks ? '' : 'opacity-45'}`}>
          {(['loss', 'gain'] as const).map((kind) => (
            <Row key={kind} mark={<LegendMark {...LOSS_AND_GAIN[kind]} />}>
              {changeName(kind)}
            </Row>
          ))}
        </ul>
        {pair && shown !== 'radar' && (
          <ul className="mt-1 text-2xs text-mist">
            <Row mark={<LegendMark mark="stripes" colour={MAP_COLOURS.notCompared} />}>{cloud}</Row>
          </ul>
        )}
        {marks && steps.count > 0 && (
          <div className="-mx-1 mt-1.5 flex items-center justify-between gap-1">
            <button type="button" className="btn-icon !h-9 !w-9 disabled:opacity-35 max-[720px]:!h-11 max-[720px]:!w-11" disabled={steps.at <= 0} onClick={() => steps.go(steps.at - 1)} aria-label={say('The change before', 'আগের বদল')}>
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <button type="button" onClick={() => steps.go(Math.max(0, steps.at))} className="tabular min-h-[36px] flex-1 rounded-lg text-2xs font-semibold text-accent-text transition duration-300 hover:text-foam max-[720px]:min-h-[44px]">
              {steps.at < 0 ? say('Go through them, largest first', 'একে একে দেখুন, বড়টি আগে') : say(`Change ${steps.at + 1} of ${steps.count}`, `${steps.count}টির মধ্যে ${steps.at + 1} নম্বর`)}
            </button>
            <button type="button" className="btn-icon !h-9 !w-9 disabled:opacity-35 max-[720px]:!h-11 max-[720px]:!w-11" disabled={steps.at >= steps.count - 1} onClick={() => steps.go(steps.at + 1)} aria-label={say('The next change', 'পরের বদল')}>
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function Ramp({ stops, words }: { stops: string; words: string[] }) {
  return (
    <div className="mb-2">
      <div aria-hidden="true" className="h-2.5 rounded-full" style={{ background: stops }} />
      <p className="mt-1.5 flex justify-between gap-2 text-2xs leading-[1.3] text-foam/85">
        {words.map((word, i) => (
          <span key={word} className={i === 0 ? '' : i === words.length - 1 ? 'text-right' : 'text-center'}>
            {word}
          </span>
        ))}
      </p>
    </div>
  );
}

function Row({ mark, children }: { mark: ReactNode; children: ReactNode }) {
  return (
    <li className="flex items-center gap-2.5">
      {mark}
      <span>{children}</span>
    </li>
  );
}

function Switch({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <span className="relative inline-flex h-6 w-10 shrink-0">
      <input type="checkbox" role="switch" checked={on} onChange={(e) => onChange(e.target.checked)} className="peer absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0" />
      <span
        aria-hidden="true"
        className="h-6 w-10 rounded-full border border-line bg-white/10 transition duration-300 ease-river after:absolute after:left-[4px] after:top-[4px] after:h-4 after:w-4 after:rounded-full after:bg-foam after:transition-transform after:duration-300 after:ease-river after:content-[''] peer-checked:border-accent peer-checked:bg-accent peer-checked:after:translate-x-4 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent-text"
      />
    </span>
  );
}
