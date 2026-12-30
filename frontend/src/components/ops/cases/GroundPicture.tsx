import { useId, useMemo } from 'react';
import { say } from '../../../i18n/localise';
import { GroundPicture as Ground } from '../../community/GroundPicture';
import { SATELLITE_CREDIT } from '../../map/satelliteFile';
import { LOSS_AND_GAIN } from '../../map/workspace/spotLook';
import { marksIn, scaleOf, type Frame } from './groundFrame.ts';

/** The drawing on the picture is made in this width and grows with the box. */
const WIDTH = 320;

/** The ground from above with the exact spot in the middle, and what the satellite check marked around it. */
export function GroundPicture({
  lat,
  lon,
  metres,
  exact,
  shapes = null,
}: {
  lat: number;
  lon: number;
  metres: number;
  /** a ring marks the spot; without it the picture only shows the place */
  exact: boolean;
  shapes?: GeoJSON.FeatureCollection | null;
}) {
  return (
    <figure>
      <Ground
        view={{ centre: [lat, lon], metres }}
        label={exact ? say('Satellite picture of the spot of this case', 'কেসের জায়গার স্যাটেলাইট ছবি') : say('Satellite picture of the place', 'এলাকার স্যাটেলাইট ছবি')}
        className="aspect-[1/0.78] rounded-[12px]"
      >
        {(tall) => <OnTheGround frame={{ lat, lon, metres, width: WIDTH, height: WIDTH * tall }} exact={exact} shapes={shapes} />}
      </Ground>
      <figcaption className="mt-1.5 text-2xs text-haze">{say(`${SATELLITE_CREDIT}, February`, 'কোপার্নিকাস সেন্টিনেল ছবি, ফেব্রুয়ারি ২০২৬')}</figcaption>
    </figure>
  );
}

function OnTheGround({ frame, exact, shapes }: { frame: Frame; exact: boolean; shapes: GeoJSON.FeatureCollection | null }) {
  const { lat, lon, metres, width, height } = frame;
  const id = `ground${useId().replaceAll(':', '')}`;
  const marks = useMemo(() => marksIn({ lat, lon, metres, width, height }, shapes), [lat, lon, metres, width, height, shapes]);
  const scale = scaleOf(frame);
  const [x, y] = [width / 2, height / 2];
  return (
    <svg aria-hidden="true" viewBox={`0 0 ${width} ${height}`} className="absolute inset-0 h-full w-full" fill="none">
      <defs>
        <pattern id={`${id}-loss`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <path d="M1 0V6" stroke={LOSS_AND_GAIN.loss.colour} strokeWidth="1.5" />
        </pattern>
        <pattern id={`${id}-gain`} width="10" height="6" patternUnits="userSpaceOnUse">
          <path d="M0 3.6q2.5-3 5 0t5 0" stroke={LOSS_AND_GAIN.gain.colour} strokeWidth="1.3" />
        </pattern>
      </defs>
      {(['loss', 'gain'] as const).map(
        (kind) =>
          marks[kind] && (
            <g key={kind} fillRule="evenodd">
              <path d={marks[kind]} fill={LOSS_AND_GAIN[kind].colour} fillOpacity="0.16" />
              <path d={marks[kind]} fill={`url(#${id}-${kind})`} stroke={LOSS_AND_GAIN[kind].colour} strokeWidth="1.4" strokeLinejoin="round" />
            </g>
          ),
      )}
      {exact && (
        <g>
          <circle cx={x} cy={y} r="17" stroke="rgba(4,16,15,0.75)" strokeWidth="5" />
          <circle cx={x} cy={y} r="17" className="stroke-place" strokeWidth="2.4" />
          <path d={`M${x - 26} ${y}h9M${x + 17} ${y}h9M${x} ${y - 26}v9M${x} ${y + 17}v9`} className="stroke-place" strokeWidth="2.4" strokeLinecap="round" />
        </g>
      )}
      <g transform={`translate(12 ${height - 13})`} className="stroke-foam" strokeWidth="1.6">
        <path d={`M0 -5V0H${scale.pixels}V-5`} stroke="rgba(4,16,15,0.7)" strokeWidth="4" />
        <path d={`M0 -5V0H${scale.pixels}V-5`} />
        <text x="1" y="-9" className="fill-foam stroke-none text-[11px] font-semibold [text-shadow:0_1px_5px_rgba(4,16,15,1)]">
          {scale.metres >= 1000 ? `${scale.metres / 1000} km` : `${scale.metres} m`}
        </text>
      </g>
    </svg>
  );
}
