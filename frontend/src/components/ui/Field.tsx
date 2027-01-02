import { useId, type ReactNode } from 'react';

/** A form control with its name, its hint and its error tied to it for screen readers. */
export function Field({
  label,
  hint,
  error,
  optional,
  children,
  className = '',
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  /** The word for "optional", when the field may stay empty. */
  optional?: ReactNode;
  children: (ids: { id: string; 'aria-describedby': string | undefined; 'aria-invalid': true | undefined }) => ReactNode;
  className?: string;
}) {
  const id = useId();
  const noteId = `${id}-note`;
  return (
    <div className={className}>
      <label htmlFor={id} className="field-label">
        {label}
        {optional && ' '}
        {optional && <span className="ml-1.5 text-xs font-normal text-haze">{optional}</span>}
      </label>
      {children({ id, 'aria-describedby': hint || error ? noteId : undefined, 'aria-invalid': error ? true : undefined })}
      {(error || hint) && (
        <p id={noteId} className={error ? 'mt-1.5 text-xs font-semibold text-loss-text' : 'field-hint'} role={error ? 'alert' : undefined}>
          {error || hint}
        </p>
      )}
    </div>
  );
}
