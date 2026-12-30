import type { ReactNode } from 'react';

const BED = 'M1 12H16L26 32H42L50 12H63';
const WATER = 'M20 20H46.8';

/** What each picture adds to the same cut through a canal: ground in sand colour, water in teal. */
const SCENES: Record<string, { bed?: string; water?: string | null; extra?: ReactNode }> = {
  bank_erosion: {
    bed: 'M1 12H9L12 17L9.5 21L15 32H42L50 12H63',
    extra: (
      <g className="text-sand">
        <path d="M13.5 13.5L20.5 10.5L25 20.5L17.5 21.5L15.5 17.5Z" fill="currentColor" fillOpacity="0.28" stroke="currentColor" />
        <path d="M27 25.5L30.5 24L32 27.5L28.5 28.5Z" stroke="currentColor" />
      </g>
    ),
    water: 'M28 20H46.8',
  },
  bare_fill: {
    water: 'M20 20H25M43 20H46.8',
    extra: (
      <g className="text-sand">
        <path d="M22 31.5C27 24 29.5 14.5 34 14.5C38.5 14.5 41 23 45 31.5Z" fill="currentColor" fillOpacity="0.28" stroke="currentColor" />
        <path d="M34 3.5V9M30.5 6.5L34 10L37.5 6.5" stroke="currentColor" />
      </g>
    ),
  },
  built_surface: {
    extra: (
      <g className="text-foam">
        <path d="M27 26V11L34.5 4.5L42 11V26" fill="currentColor" fillOpacity="0.12" stroke="currentColor" />
        <path d="M24.5 13L34.5 4.5L44.5 13M27 26V32M42 26V31M32 26V18.5H37V26" stroke="currentColor" />
      </g>
    ),
    water: 'M20 26H26M43 26H44.4',
  },
  vegetation_covered_waterway: {
    extra: (
      <g className="text-leaf" fill="currentColor" fillOpacity="0.28" stroke="currentColor">
        <path d="M21.5 19.5C20.5 14 24 12.5 26.5 13C28 15.5 26.5 19 21.5 19.5Z" />
        <path d="M31 19.5C26.5 16.5 28 12.5 30.5 10.5C33.5 12.5 34.5 16.5 31 19.5Z" />
        <path d="M34.5 19.5C34 14.5 37.5 12.5 40.5 13C41 16.5 38.5 19 34.5 19.5Z" />
        <path d="M43 19.5C41.5 16.5 43.5 14 46 13.5C48 16 46.5 18.5 43 19.5Z" />
      </g>
    ),
  },
  flood_condition: {
    water: 'M1 8C5 5.5 8 5.5 12 8S19 10.5 23 8S30 5.5 34 8S41 10.5 45 8S52 5.5 56 8S61 9.5 63 8',
    extra: <path className="text-accent-text" d="M34 28V15.5M29.5 20L34 15.5L38.5 20" stroke="currentColor" />,
  },
  open_water: {
    water: 'M20 20C22.5 18 25 18 27 20S31.5 22 33.5 20S38 18 40 20S45 22 46.8 20',
    extra: <path className="text-accent-text" d="M27 26.5C29 25 31 25 33 26.5S37 28 39 26.5" stroke="currentColor" opacity="0.6" />,
  },
  seasonal_waterway: { water: 'M23 26H26M30 26H33M37 26H40M43 26H44.4' },
};

/** A small drawing of what was reported: every kind is the same canal, cut through, with one thing different. */
export function KindPicture({ kind, className = 'h-9 w-[58px]' }: { kind: string; className?: string }) {
  const scene = SCENES[kind] || {};
  return (
    <svg viewBox="0 0 64 36" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`shrink-0 ${className}`}>
      <path className="text-sand" d={scene.bed || BED} stroke="currentColor" />
      {scene.water !== null && <path className="text-accent-text" d={scene.water || WATER} stroke="currentColor" />}
      {scene.extra}
    </svg>
  );
}
