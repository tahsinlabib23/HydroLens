import { useId, type ReactNode } from 'react';
import { MAP_COLOURS } from '../../map/layerCatalog';

/**
 * Small drawings for the guide, seen from above like the satellite pictures: fields, a river, sand, houses.
 * The marks have exactly the colours and patterns of the map.
 */
const LAND = 'fill-[#2b4a35]';
const FIELD = 'stroke-[#4a6b4a]';
const WATER = MAP_COLOURS.riverSeen;

/** Lines for "water became land", waves for "land became water", as on the map. */
function Patterns({ id }: { id: string }) {
  return (
    <defs>
      <pattern id={`${id}-loss`} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <path d="M1 0V5" stroke={MAP_COLOURS.loss} strokeWidth="1.5" />
      </pattern>
      <pattern id={`${id}-gain`} width="9" height="5.5" patternUnits="userSpaceOnUse">
        <path d="M0 3.4q2.25-2.8 4.5 0t4.5 0" stroke={MAP_COLOURS.gain} strokeWidth="1.3" fill="none" />
      </pattern>
    </defs>
  );
}

const Mark = ({ id, kind, d }: { id: string; kind: 'loss' | 'gain'; d: string }) => (
  <g strokeLinejoin="round">
    <path d={d} fill={MAP_COLOURS[kind]} fillOpacity="0.2" stroke="rgba(4,16,15,0.6)" strokeWidth="3.4" />
    <path d={d} fill={`url(#${id}-${kind})`} stroke={MAP_COLOURS[kind]} strokeWidth="1.7" />
  </g>
);

const Fields = ({ d }: { d: string }) => <path d={d} className={FIELD} strokeWidth="0.8" fill="none" opacity="0.8" />;

function House({ x, y, turn = 0 }: { x: number; y: number; turn?: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${turn})`}>
      <rect x="-3.6" y="-2.6" width="7.2" height="5.2" rx="0.5" className="fill-sand" />
      <path d="M-3.6 0h7.2" className="stroke-sand-deep" strokeWidth="0.7" />
    </g>
  );
}

const Tree = ({ x, y }: { x: number; y: number }) => <circle cx={x} cy={y} r="2.5" className="fill-leaf" opacity="0.75" />;

type Moment = 'before' | 'after' | 'map';

/** A sandbar that appears in the river. */
const RIVER = 'M-2 60C24 74 38 44 66 48S108 30 134 34V2C108 -2 92 14 66 16S24 28 -2 20Z';
const SANDBAR = 'M30 42C38 33 52 29 66 28s24-7 34-6c4 1 2 5-4 8-10 5-20 8-32 10S26 50 30 42Z';
/** A bank that is eaten away: the earlier edge and the later one. */
const BANK = 'M-2 44C22 40 44 47 66 44S110 38 134 42V-2H-2Z';
const BANK_LATER = 'M-2 44C14 41 26 46 34 52C46 63 78 62 92 50C102 41 118 39 134 42V-2H-2Z';
const BITE = 'M26 44.4C40 45.6 54 45.8 66 44S88 40.4 102 40.4C98 43 96 46 92 50C78 62 46 63 34 52C31.4 49.6 29 46.6 26 44.4Z';

export function ChangeDrawing({ kind, moment }: { kind: 'loss' | 'gain'; moment: Moment }) {
  const id = `g${useId().replaceAll(':', '')}`;
  const dim = moment === 'map' ? 0.62 : 1;
  return (
    <svg aria-hidden="true" viewBox="0 0 132 80" className="block w-full rounded-[8px] bg-abyss">
      <Patterns id={id} />
      <g opacity={dim}>
        <rect width="132" height="80" className={LAND} />
        {kind === 'loss' ? (
          <>
            <Fields d="M0 66 24 78M20 64l22 16M44 56l24 24M72 52l22 28M98 42l20 38M10 80l122-34M0 6l30 12M34 0l14 16M66 0l4 12M104 0l3 6" />
            <path d={RIVER} fill={WATER} />
            {moment !== 'before' && <path d={SANDBAR} className="fill-sand" />}
            <House x={92} y={64} turn={-14} />
            <House x={104} y={58} turn={-14} />
            <Tree x={112} y={65} />
            <Tree x={30} y={74} />
          </>
        ) : (
          <>
            <path d={moment === 'before' ? BANK : BANK_LATER} fill={WATER} />
            <Fields d={moment === 'before' ? 'M8 46v34M30 45v35M52 46v34M76 45v35M100 41v39M0 62l132-3' : 'M8 46v34M30 52v28M52 62v18M76 61v19M100 45v35M0 70l132-3'} />
            {moment === 'before' && (
              <>
                <House x={48} y={53} turn={4} />
                <House x={62} y={52} turn={-3} />
                <Tree x={72} y={55} />
                <Tree x={40} y={57} />
              </>
            )}
            <House x={60} y={71} turn={2} />
            <House x={84} y={69} turn={-4} />
            <Tree x={94} y={64} />
          </>
        )}
      </g>
      {moment === 'map' && <Mark id={id} kind={kind} d={kind === 'loss' ? SANDBAR : BITE} />}
    </svg>
  );
}

/** Watched places along a river, one of them open, and a spot chosen freely. */
export function PlacesDrawing() {
  return (
    <svg aria-hidden="true" viewBox="0 0 320 168" className="block w-full rounded-[12px]" preserveAspectRatio="xMidYMid slice">
      <rect width="320" height="168" className={LAND} />
      <Fields d="M0 30 90 0M0 70 120 10M0 118 70 84M10 168 84 110M60 168l50-44M210 168l30-60M250 168l24-66M292 168l22-70M196 0l30 50M236 0l28 44M276 0l24 40M200 96l120-26M206 130l114-28M190 40l130-24" />
      <path d="M128 -4C104 26 152 50 138 84S100 134 128 172H182C158 138 192 116 184 82S158 30 176 -4Z" fill={WATER} />
      <path d="M150 26c10 8 14 22 11 34-3 9-8 6-10-4-2-11-7-22-1-30ZM148 104c6-6 14-2 13 8-1 12-9 22-14 20-7-3-5-22 1-28Z" className="fill-sand" />
      <path d="M182 62C220 50 236 84 272 70S306 40 324 46" fill="none" stroke={WATER} strokeWidth="5" strokeLinecap="round" />
      <path d="M-4 96C30 88 40 116 74 106S116 104 124 112" fill="none" stroke={WATER} strokeWidth="4" strokeLinecap="round" />
      {[
        [112, 34],
        [84, 104],
      ].map(([x, y]) => (
        <circle key={x} cx={x} cy={y} r="6" className="fill-place stroke-foam" strokeWidth="2" />
      ))}
      <circle cx="196" cy="92" r="15" className="fill-place/25 stroke-place" strokeWidth="1.5" />
      <circle cx="196" cy="92" r="8" className="fill-place stroke-foam" strokeWidth="2.5" />
      <g className="stroke-foam" strokeWidth="2" fill="none" strokeLinecap="round">
        <circle cx="272" cy="70" r="11" />
        <path d="M272 52v9M272 79v9M254 70h9M281 70h9" />
      </g>
    </svg>
  );
}

/** Homes and a school close to a marked spot, inside the distance that is counted. */
export function NearbyDrawing() {
  const id = `g${useId().replaceAll(':', '')}`;
  return (
    <svg aria-hidden="true" viewBox="0 0 132 80" className="block w-full rounded-[12px]" preserveAspectRatio="xMidYMid slice">
      <Patterns id={id} />
      <rect width="132" height="80" className={LAND} />
      <path d={BANK_LATER} fill={WATER} />
      <Fields d="M8 46v34M30 52v28M52 62v18M76 61v19M100 45v35M0 70l132-3" />
      <ellipse cx="64" cy="52" rx="50" ry="24" className="fill-foam/10 stroke-foam" strokeWidth="1" strokeDasharray="3 2.4" />
      <Mark id={id} kind="gain" d={BITE} />
      <House x={46} y={67} turn={3} />
      <House x={58} y={70} turn={-3} />
      <House x={98} y={58} turn={-8} />
      <g transform="translate(78 68)">
        <rect x="-7" y="-3" width="14" height="6.4" rx="0.6" className="fill-foam" />
        <path d="M0-3v-6" className="stroke-foam" strokeWidth="0.9" />
        <path d="M0-9h5v3H0z" className="fill-leaf" />
      </g>
      <House x={122} y={70} turn={-4} />
      <House x={9} y={72} turn={6} />
    </svg>
  );
}

/** The two pictures with the line between them. */
export function DividerDrawing() {
  const id = `g${useId().replaceAll(':', '')}`;
  const scene = (later: boolean): ReactNode => (
    <>
      <rect width="132" height="80" className={LAND} />
      <Fields d="M0 66 24 78M20 64l22 16M44 56l24 24M72 52l22 28M98 42l20 38M10 80l122-34M0 6l30 12M34 0l14 16M66 0l4 12M104 0l3 6" />
      <path d={RIVER} fill={WATER} />
      {later && <path d={SANDBAR} className="fill-sand" />}
    </>
  );
  return (
    <svg aria-hidden="true" viewBox="0 0 132 80" className="block w-full rounded-[12px]" preserveAspectRatio="xMidYMid slice">
      <defs>
        <clipPath id={id}>
          <rect x="66" width="66" height="80" />
        </clipPath>
      </defs>
      {scene(false)}
      <g clipPath={`url(#${id})`}>{scene(true)}</g>
      <path d="M66 0v80" stroke="#fff" strokeWidth="1.2" />
      <circle cx="66" cy="40" r="7.5" fill="#fff" />
      <path d="M62.8 40h6.4M64.2 38.2 62.4 40l1.8 1.8M67.8 38.2l1.8 1.8-1.8 1.8" className="stroke-accent-ink" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </svg>
  );
}
