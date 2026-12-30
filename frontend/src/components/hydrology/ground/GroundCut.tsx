import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { MoveVertical } from 'lucide-react';
import { say } from '../../../i18n/localise';
import { NumberTable } from '../NumberTable';
import { ProbeTip } from '../ProbeTip';
import { useProbe } from '../useProbe';
import { useWidth } from '../useWidth';
import { inWords } from '../words';
import { cutAlong, heightTicks, WATER_COLOUR, type CutPoint, type Scale } from './heights.ts';
import type { GroundPicture } from './loadHeights';

const CUT_HEIGHT = 208;
const EARTH = '#6b5535';
const EARTH_EDGE = '#d8c199';
const WATER_EDGE = '#53d5dc';
/** how deep the water is drawn, in pixels: only a sign, the height map does not know the depth */
const WATER_SIGN = 11;

const runsOfWater = (points: CutPoint[]) => {
  const runs: Array<[number, number]> = [];
  points.forEach((p, i) => {
    if (!p.water) return;
    const last = runs[runs.length - 1];
    if (last && last[1] === i - 1) last[1] = i;
    else runs.push([i, i]);
  });
  return runs;
};

/** The place from above, coloured by height, with a line across it that can be moved; below it the ground cut open there. */
export function GroundCut({ ground, scale, placeName }: { ground: GroundPicture; scale: Scale; placeName: string }) {
  const { grid, water, hasWater, picture } = ground;
  const [box, width] = useWidth<HTMLDivElement>();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [row, setRow] = useState(() => Math.floor(grid.height / 2));
  const mapHeight = Math.round((width * grid.height) / grid.width);
  const points = useMemo(() => cutAlong(grid, water, row), [grid, water, row]);
  const probe = useProbe({ count: points.length, left: 0, right: width, start: Math.floor(points.length / 2), page: Math.round(points.length / 10) });

  useEffect(() => {
    const target = canvas.current;
    if (!target) return;
    target.width = grid.width;
    target.height = grid.height;
    target.getContext('2d')?.putImageData(picture, 0, 0);
  }, [grid, picture]);

  const moveTo = (event: PointerEvent<HTMLElement>) => {
    const area = box.current!.getBoundingClientRect();
    setRow(Math.max(0, Math.min(grid.height - 1, Math.floor(((event.clientY - area.top) / area.height) * grid.height))));
  };
  const dragging = (event: PointerEvent<HTMLElement>) => event.currentTarget.hasPointerCapture(event.pointerId);
  const onKeyDown = (event: KeyboardEvent) => {
    const small = Math.max(1, Math.round(grid.height / 90));
    const by = { ArrowUp: -small, ArrowRight: -small, ArrowDown: small, ArrowLeft: small, PageUp: -small * 9, PageDown: small * 9, Home: -grid.height, End: grid.height }[event.key];
    if (by === undefined) return;
    event.preventDefault();
    setRow((now) => Math.max(0, Math.min(grid.height - 1, now + by)));
  };

  const north = ((grid.height / 2 - row) * grid.cell) / 1000;
  const where =
    Math.abs(north) < 0.05
      ? say('through the middle', 'ঠিক মাঝখান দিয়ে')
      : north > 0
        ? say(`${north.toFixed(1)} km north of the middle`, `মাঝখান থেকে ${north.toFixed(1)} কিমি উত্তরে`)
        : say(`${(-north).toFixed(1)} km south of the middle`, `মাঝখান থেকে ${(-north).toFixed(1)} কিমি দক্ষিণে`);

  const cutTop = 14;
  const x = (i: number) => ((i + 0.5) / points.length) * width;
  const y = (metres: number) => cutTop + (1 - (metres - scale.low) / (scale.high - scale.low)) * (CUT_HEIGHT - cutTop);
  const surface = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.metres).toFixed(1)}`).join('');
  const heights = points.map((p) => p.metres);
  const lowest = Math.min(...heights);
  const highest = Math.max(...heights);
  const kilometres = (grid.width * grid.cell) / 1000;
  const kmStep = [1, 2, 5, 10].find((s) => (s / kilometres) * width >= 58) ?? 10;
  const stretch = width ? Math.round((CUT_HEIGHT - cutTop) / (scale.high - scale.low) / (width / (kilometres * 1000)) / 5) * 5 : 0;
  const read = probe.at === null ? null : points[probe.at];
  const described = read ?? points[Math.floor(points.length / 2)];
  const pointText = (p: CutPoint) => inWords(say(`${p.km.toFixed(1)} km from the western edge`, `পশ্চিম প্রান্ত থেকে ${p.km.toFixed(1)} কিমি`));

  return (
    <figure className="min-w-0">
      <div
        ref={box}
        className="relative w-full cursor-ns-resize overflow-hidden rounded-t-[14px]"
        style={{ height: mapHeight || undefined, aspectRatio: mapHeight ? undefined : `${grid.width} / ${grid.height}` }}
        onClick={(event) => moveTo(event as unknown as PointerEvent<HTMLElement>)}
        onPointerDown={(event) => {
          if (event.pointerType === 'mouse' && event.button === 0) event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => dragging(event) && moveTo(event)}
      >
        <canvas
          ref={canvas}
          role="img"
          aria-label={say(`Map of ground heights in ${placeName}. Dark is low, pale is high, blue-green is water.`, `${placeName}: মাটির উচ্চতার মানচিত্র। গাঢ় মানে নিচু, হালকা মানে উঁচু, নীলচে সবুজ মানে পানি।`)}
          className="block h-full w-full"
        />
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 border-t-[1.5px] border-white/90 shadow-[0_0_6px_rgba(0,0,0,0.6)]" style={{ top: ((row + 0.5) / grid.height) * mapHeight }} />
        {probe.at !== null && (
          <div aria-hidden="true" className="pointer-events-none absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-abyss" style={{ left: x(probe.at), top: ((row + 0.5) / grid.height) * mapHeight }} />
        )}
        <span className="pointer-events-none absolute left-3 top-3 rounded-full bg-abyss/75 px-3 py-1.5 text-xs font-semibold text-foam">
          {say('Drag the line to cut elsewhere', 'রেখাটি টেনে অন্য জায়গায় কাটুন')}
        </span>
        <button
          type="button"
          role="slider"
          aria-orientation="vertical"
          aria-label={say('Where the ground is cut, from north to south', 'কোথায় কাটা হবে, উত্তর থেকে দক্ষিণে')}
          aria-valuemin={0}
          aria-valuemax={grid.height - 1}
          aria-valuenow={row}
          aria-valuetext={inWords(where)}
          onKeyDown={onKeyDown}
          onClick={(event) => event.stopPropagation()}
          onPointerDown={(event) => {
            event.stopPropagation();
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            event.stopPropagation();
            if (dragging(event)) moveTo(event);
          }}
          className="absolute right-4 grid h-11 w-11 -translate-y-1/2 cursor-grab touch-none place-items-center rounded-full bg-white text-abyss shadow-dock active:cursor-grabbing"
          style={{ top: ((row + 0.5) / grid.height) * mapHeight }}
        >
          <MoveVertical aria-hidden="true" className="h-5 w-5" />
        </button>
      </div>

      <div
        role="slider"
        tabIndex={0}
        aria-label={say('Read the height along the cut. Use the arrow keys.', 'কাটা রেখা ধরে উচ্চতা পড়ুন। তীর চিহ্নের বোতাম ব্যবহার করুন।')}
        aria-valuemin={0}
        aria-valuemax={points.length - 1}
        aria-valuenow={probe.at ?? Math.floor(points.length / 2)}
        aria-valuetext={inWords(`${described.metres.toFixed(1)} m, ${pointText(described)}${described.water ? `, ${say('water', 'পানি')}` : ''}`)}
        className="relative cursor-crosshair touch-pan-y overflow-hidden rounded-b-[14px] bg-[#0d1412]"
        style={{ height: CUT_HEIGHT }}
        {...probe.handlers}
      >
        {width > 0 && (
          <svg aria-hidden="true" width={width} height={CUT_HEIGHT} className="block">
            <path d={`${surface}L${width} ${y(points[points.length - 1].metres)}V${CUT_HEIGHT}H0V${y(points[0].metres)}Z`} fill={EARTH} />
            {heightTicks(scale).map((v) => (
              <line key={v} x1={0} x2={width} y1={y(v)} y2={y(v)} stroke="#ffffff" strokeOpacity={v === 0 ? 0.55 : 0.13} strokeDasharray={v === 0 ? '5 5' : undefined} />
            ))}
            <path d={surface} fill="none" stroke={EARTH_EDGE} strokeWidth={1.6} strokeLinejoin="round" />
            {runsOfWater(points).map(([a, b]) => (
              <g key={a}>
                <rect x={x(a) - width / points.length / 2} width={((b - a + 1) / points.length) * width} y={y(points[a].metres)} height={WATER_SIGN} fill={WATER_COLOUR} />
                <line x1={x(a) - width / points.length / 2} x2={x(b) + width / points.length / 2} y1={y(points[a].metres)} y2={y(points[a].metres)} stroke={WATER_EDGE} strokeWidth={2} />
              </g>
            ))}
            {/* after the water, which would cover them at the edge */}
            {heightTicks(scale)
              .filter((v) => y(v) > 22)
              .map((v) => (
                <text key={v} x={10} y={v === 0 && scale.low < 0 ? y(v) + 14 : y(v) - 5} fontSize={12} fill="#dfe9e6" stroke="#0d1412" strokeOpacity={0.55} strokeWidth={3} paintOrder="stroke">
                  {v === 0 ? say('sea level', 'সমুদ্রপৃষ্ঠ') : inWords(`${v} m`)}
                </text>
              ))}
            {read && (
              <>
                <line x1={x(probe.at!)} x2={x(probe.at!)} y1={0} y2={CUT_HEIGHT} stroke="#ffffff" strokeOpacity={0.5} />
                <circle cx={x(probe.at!)} cy={y(read.metres)} r={4.5} fill="#ffffff" stroke="#0d1412" strokeWidth={2} />
              </>
            )}
          </svg>
        )}
        {read && (
          <ProbeTip x={x(probe.at!)} width={width} top={10} value={`${read.metres.toFixed(1)} m`}>
            <span className="block">{read.water ? say('water surface, above sea level', 'পানির উপরিভাগ, সমুদ্রপৃষ্ঠ থেকে') : say('above sea level', 'সমুদ্রপৃষ্ঠ থেকে')}</span>
            <span className="block">{pointText(read)}</span>
          </ProbeTip>
        )}
      </div>

      <div aria-hidden="true" className="tabular relative mt-1.5 h-5 text-xs text-haze">
        <span className="absolute left-0">{say('West', 'পশ্চিম')}</span>
        {Array.from({ length: Math.floor(kilometres / kmStep) }, (_, i) => (i + 1) * kmStep)
          .filter((km) => (km / kilometres) * width > 60 && (km / kilometres) * width < width - 62)
          .map((km) => (
            <span key={km} className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: `${(km / kilometres) * 100}%` }}>{`${km} km`}</span>
          ))}
        <span className="absolute right-0">{say('East', 'পূর্ব')}</span>
      </div>

      <figcaption className="mt-3 text-sm leading-relaxed text-mist">
        <span className="font-semibold text-foam">{say(`The ground cut open from west to east, ${where}.`, `পশ্চিম থেকে পূর্বে মাটির কাটা ছবি, ${where}।`)}</span>{' '}
        {say(`It rises from ${lowest.toFixed(1)} to ${highest.toFixed(1)} m along this line.`, `এই রেখায় উচ্চতা ${lowest.toFixed(1)} থেকে ${highest.toFixed(1)} মিটার।`)}{' '}
        {stretch > 5 && say(`Heights are drawn about ${stretch} times steeper than they are, or this land would look flat.`, `বোঝার সুবিধার জন্য উচ্চতা প্রায় ${stretch} গুণ বাড়িয়ে আঁকা, না হলে জমি সমতল দেখাত।`)}
      </figcaption>
      {hasWater && (
        <p className="mt-2 flex items-start gap-2.5 text-xs leading-relaxed text-mist">
          <span aria-hidden="true" className="mt-1 h-3 w-5 shrink-0 rounded-[3px] border-t-2 border-t-[#53d5dc]" style={{ background: WATER_COLOUR }} />
          {say('Water when the heights were measured, 2010 to 2015. The river may run elsewhere today, and its depth is not known. Narrow canals show only as dark lines.', '২০১০ থেকে ২০১৫ সালে উচ্চতা মাপার সময় যেখানে পানি ছিল। নদী এখন অন্য পথে থাকতে পারে। গভীরতা জানা নেই। সরু খাল শুধু গাঢ় রেখা হিসেবে দেখা যায়।')}
        </p>
      )}
      <div className="mt-2">
        <NumberTable
          caption={say('Heights along the cut', 'কাটা রেখা ধরে উচ্চতা')}
          columns={[
            { key: 'km', label: say('From the western edge (km)', 'পশ্চিম প্রান্ত থেকে (কিমি)') },
            { key: 'metres', label: say('Height above sea level (m)', 'সমুদ্রপৃষ্ঠ থেকে উচ্চতা (মি)') },
            { key: 'what', label: say('Water or land', 'পানি না মাটি') },
          ]}
          rows={points
            .filter((_, i) => i % Math.max(1, Math.round(500 / grid.cell)) === 0)
            .map((p) => ({ km: Number(p.km.toFixed(1)), metres: Number(p.metres.toFixed(1)), what: p.water ? say('water', 'পানি') : say('land', 'মাটি') }))}
        />
      </div>
    </figure>
  );
}
