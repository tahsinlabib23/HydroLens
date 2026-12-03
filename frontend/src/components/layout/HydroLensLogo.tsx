import { useId } from 'react';

interface HydroLensLogoProps {
  className?: string;
}

/** Canonical camera/satellite-lens river-corridor emblem for HydroLens. */
export function HydroLensLogo({ className = 'w-10 h-10 shrink-0' }: HydroLensLogoProps) {
  const uid = useId().replace(/:/g, '');
  const bgId = `hlLensBg_${uid}`;
  const clipId = `hlLensClip_${uid}`;

  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <radialGradient id={bgId} cx="35%" cy="30%" r="75%">
          <stop offset="0%" stopColor="#177D65" />
          <stop offset="65%" stopColor="#0B473B" />
          <stop offset="100%" stopColor="#062822" />
        </radialGradient>
        <clipPath id={clipId}>
          <circle cx="32" cy="32" r="22.2" />
        </clipPath>
      </defs>

      {/* Outer Camera/Satellite Lens Focus Ring */}
      <circle cx="32" cy="32" r="28" stroke="#0B3B34" strokeWidth="5.2" opacity="0.22" />
      <circle
        cx="32"
        cy="32"
        r="28"
        stroke="#0F766E"
        strokeWidth="3.2"
        strokeDasharray="28 7 11 7"
        strokeLinecap="round"
      />

      {/* Optical Aperture Disc */}
      <circle cx="32" cy="32" r="22.5" fill={`url(#${bgId})`} stroke="#5EEAD4" strokeWidth="1.8" />

      {/* River Corridor & Alert Beacon inside Optical Glass */}
      <g clipPath={`url(#${clipId})`}>
        <path
          d="M25.5 7 C32.5 18.5, 17 27.5, 27 38 C34 45.5, 28.5 53, 31.5 59"
          stroke="#5EEAD4"
          strokeWidth="7.2"
          strokeLinecap="round"
        />
        <path
          d="M25.5 7 C32.5 18.5, 17 27.5, 27 38 C34 45.5, 28.5 53, 31.5 59"
          stroke="#CCFBF1"
          strokeWidth="1.5"
          strokeLinecap="round"
          opacity="0.55"
        />
        <path
          d="M36 8 C42 18.5, 29.5 27.5, 37.5 37.5 C42.5 43.5, 39 51, 41 58"
          stroke="#FFFFFF"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeDasharray="4.2 3.4"
          opacity="0.88"
        />
        <path
          d="M15.5 23.5 A 18 18 0 0 1 28.5 13.5"
          stroke="#FFFFFF"
          strokeWidth="2"
          strokeLinecap="round"
          opacity="0.28"
        />
        <circle cx="43.5" cy="21" r="4.3" fill="#FBBF24" stroke="#072D26" strokeWidth="1.4" />
      </g>
    </svg>
  );
}
