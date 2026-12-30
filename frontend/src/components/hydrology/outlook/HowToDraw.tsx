import { say } from '../../../i18n/localise';

/** A drawing, not data: where the line across a bank begins and where it ends. */
export function HowToDraw() {
  return (
    <svg viewBox="0 0 560 300" role="img" aria-label={say('The line starts in the water, crosses one bank and ends on the land', 'রেখা পানিতে শুরু হয়, একটি তীর পার হয় এবং মাটিতে শেষ হয়')} className="block h-auto w-full rounded-[18px] bg-tide">
      <path d="M0 0H560V300H0Z" fill="#3b3a2a" />
      {/* fields on the land side */}
      <g stroke="rgba(216,193,153,0.28)" strokeWidth="1.2" fill="none">
        <path d="M384 0L402 96L560 74M402 96L418 196L560 180M418 196L408 300M470 0L484 84M492 190L486 300M300 0L322 44" />
      </g>
      <path d="M0 0H262C300 44 318 82 306 132C294 184 326 226 356 300H0Z" fill="#a98b5d" />
      <path d="M0 0H238C276 46 294 84 282 134C270 186 302 228 330 300H0Z" fill="#17606b" />
      <g fill="none" stroke="rgba(213,243,241,0.32)" strokeWidth="1.6" strokeLinecap="round">
        <path d="M40 60C80 52 104 66 142 58M96 118C132 110 160 122 196 114M28 214C66 206 92 220 130 212M150 262C186 254 212 266 246 258M176 40C190 37 206 40 218 38" />
      </g>
      <path d="M150 168L432 128" stroke="#ffc563" strokeWidth="4" strokeDasharray="11 8" />
      <circle cx="150" cy="168" r="17" fill="#53d5dc" stroke="#04100f" strokeWidth="3" />
      <circle cx="432" cy="128" r="17" fill="#ffc563" stroke="#04100f" strokeWidth="3" />
      <g fontSize="17" fontWeight="800" textAnchor="middle" fill="#04100f">
        <text x="150" y="174">{say('1', '১')}</text>
        <text x="432" y="134">{say('2', '২')}</text>
      </g>
      <g fontSize="17" fontWeight="700" fill="#f4f8f7" stroke="rgba(4,16,15,0.6)" strokeWidth="4" paintOrder="stroke">
        <text x="150" y="212" textAnchor="middle">{say('Start in the water', 'শুরু পানিতে')}</text>
        <text x="440" y="172" textAnchor="middle">{say('End on the land', 'শেষ মাটিতে')}</text>
      </g>
    </svg>
  );
}
