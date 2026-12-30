import { useId } from 'react';
import type { LegendRow } from '../mapTypes';

/** One mark of the map as a small picture: the same colour and the same pattern, so colour is never the only difference. */
export function LegendMark({ colour, mark, wide = false }: { colour: string; mark: LegendRow['mark']; wide?: boolean }) {
  const id = `mark${useId().replaceAll(':', '')}`;
  const width = wide ? 34 : 22;
  const box = { x: 1, y: 1, width: width - 2, height: 14, rx: 3 };
  return (
    <svg aria-hidden="true" viewBox={`0 0 ${width} 16`} width={width} height="16" className="shrink-0" fill="none">
      <defs>
        {mark === 'hatch' && (
          <pattern id={id} width="4.5" height="4.5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <path d="M1 0V4.5" stroke={colour} strokeWidth="1.4" />
          </pattern>
        )}
        {mark === 'stripes' && (
          <pattern id={id} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <path d="M1.25 0V5" stroke={colour} strokeWidth="2.5" />
          </pattern>
        )}
        {mark === 'waves' && (
          <pattern id={id} width="8" height="5" patternUnits="userSpaceOnUse">
            <path d="M0 3.2q2-2.6 4 0t4 0" stroke={colour} strokeWidth="1.2" />
          </pattern>
        )}
      </defs>
      {mark === 'fill' && <rect {...box} fill={colour} fillOpacity="0.72" stroke={colour} strokeWidth="1.2" />}
      {(mark === 'hatch' || mark === 'waves') && (
        <>
          <rect {...box} fill={colour} fillOpacity="0.2" />
          <rect {...box} fill={`url(#${id})`} stroke={colour} strokeWidth="1.6" />
        </>
      )}
      {mark === 'stripes' && <rect {...box} fill={`url(#${id})`} stroke={colour} strokeOpacity="0.6" />}
      {mark === 'outline' && <rect {...box} stroke={colour} strokeWidth="1.7" />}
      {mark === 'dashed' && <rect {...box} stroke={colour} strokeWidth="1.7" strokeDasharray="3.6 2.4" />}
      {(mark === 'line' || mark === 'broken-line') && (
        <path d={`M1 11C${width * 0.3} 3 ${width * 0.6} 14 ${width - 1} 5`} stroke={colour} strokeWidth="2.6" {...(mark === 'line' ? { strokeLinecap: 'round' } : { strokeDasharray: '5 3.6' })} />
      )}
      {mark === 'dot' && <circle cx={width / 2} cy="8" r="5" fill={colour} stroke="#f4f8f7" strokeWidth="1.6" />}
      {mark === 'ring' && <circle cx={width / 2} cy="8" r="5.4" fill={colour} fillOpacity="0.2" stroke={colour} strokeWidth="2.2" />}
      {mark === 'pin' && <path d={`M${width / 2} 15c-3-4-4.6-6-4.6-8.4a4.6 4.6 0 0 1 9.2 0c0 2.4-1.6 4.4-4.6 8.4Z`} fill={colour} />}
    </svg>
  );
}
