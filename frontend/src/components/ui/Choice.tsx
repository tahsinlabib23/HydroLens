import type { ReactNode } from 'react';

/** A few choices in one round pill, one of them on. */
export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
  size = 'medium',
  className = '',
}: {
  /** What is being chosen, for screen readers. */
  label: string;
  value: T;
  options: Array<{ value: T; label: ReactNode; disabled?: boolean; hint?: string }>;
  onChange: (value: T) => void;
  size?: 'small' | 'medium';
  className?: string;
}) {
  return (
    <div role="group" aria-label={label} className={`pill-row max-w-full overflow-x-auto border border-line bg-white/5 ${className}`}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          disabled={option.disabled}
          title={option.hint}
          onClick={() => onChange(option.value)}
          className={`pill-choice shrink-0 disabled:opacity-40 ${size === 'small' ? 'min-h-[36px] !px-3.5 !py-1.5 !text-xs' : 'min-h-[40px]'}`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
