import { useState } from 'react';
import { say } from '../../../i18n/localise';
import { useWidth } from '../useWidth';
import { roundLength } from '../../community/ground';
import { lineLook } from './look';
import { courseOf, type Waterway } from './waterways';
import { distance, kilometres, kindCount, kindName, nameOf, saysItsKind } from './words';

/** No course is drawn higher than this, so that a winding river does not push the list apart. */
const TALLEST = { narrow: 120, wide: 170 };
const FIRST = 7;
const EDGE = 4;

/** Every named river and canal, longest first, each with its real course turned level, all at one scale. */
export function WaterIndex({ named, unnamed }: { named: Waterway[]; unnamed: Waterway[] }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const [all, setAll] = useState(false);
  if (!named.length) return <Unnamed list={unnamed} />;
  const courses = named.map((w) => courseOf(w.lines));
  const room = Math.max(0, width - 2 * EDGE);
  const scale = Math.min(room / Math.max(...courses.map((c) => c.wide)), (width < 520 ? TALLEST.narrow : TALLEST.wide) / Math.max(...courses.map((c) => c.high)));
  const bar = scale > 0 ? roundLength(Math.min(120, width / 3) / scale) : 0;
  const shown = all ? named : named.slice(0, FIRST);

  return (
    <div>
      <div className="sm:pl-[196px]">
        <div ref={box} aria-hidden="true" className="flex h-8 items-center gap-2 text-xs text-haze">
          {bar > 0 && (
            <>
              <span className="h-1.5 border-x border-b border-haze" style={{ width: bar * scale }} />
              {distance(bar)}
            </>
          )}
        </div>
      </div>
      <ol className="border-t border-hair">
        {shown.map((w, i) => {
          const c = courses[i];
          const { stroke, width: thick, dash } = lineLook(w.kind);
          return (
            <li key={w.key} className="grid items-center gap-x-6 gap-y-2 border-b border-hair py-4 sm:grid-cols-[172px_minmax(0,1fr)]">
              <div className="flex items-baseline justify-between gap-4 sm:block">
                <div className="min-w-0">
                  <span className="block text-[15px] font-bold leading-snug text-foam">{nameOf(w)}</span>
                  {!saysItsKind(w) && <span className="block text-xs text-haze">{kindName(w.kind)}</span>}
                </div>
                <span className="tabular shrink-0 text-lg font-bold text-foam sm:mt-1 sm:block">
                  {kilometres(w.metres)} <span className="text-xs font-semibold text-mist">km</span>
                </span>
              </div>
              {width > 0 && (
                <svg aria-hidden="true" width={width} height={Math.max(12, c.high * scale + 2 * EDGE)} className="block max-w-full overflow-visible">
                  {c.lines.map((line, j) => (
                    <path
                      key={j}
                      d={line.map(([x, y], k) => `${k ? 'L' : 'M'}${(EDGE + x * scale).toFixed(1)} ${(EDGE + y * scale).toFixed(1)}`).join('')}
                      fill="none"
                      stroke={stroke}
                      strokeWidth={thick}
                      strokeDasharray={dash}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  ))}
                </svg>
              )}
            </li>
          );
        })}
      </ol>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-x-8 gap-y-2">
        <Unnamed list={unnamed} />
        {named.length > FIRST && (
          <button type="button" onClick={() => setAll(!all)} aria-expanded={all} className="btn btn-sm btn-quiet">
            {all ? say('Show fewer', 'কম দেখান') : say(`Show all ${named.length}`, `সব ${named.length}টি দেখান`)}
          </button>
        )}
      </div>
    </div>
  );
}

function Unnamed({ list }: { list: Waterway[] }) {
  if (!list.length) return null;
  return (
    <p className="text-sm leading-relaxed text-mist">
      {say('Without a name on the map: ', 'মানচিত্রে নাম নেই: ')}
      {list.map((w) => `${kindCount(w.kind, w.pieces)} (${distance(w.metres)})`).join(', ')}
    </p>
  );
}
