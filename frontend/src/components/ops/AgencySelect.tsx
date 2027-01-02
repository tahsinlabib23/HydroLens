import { AGENCIES, agencyName } from './agencies.ts';

/** The responsible agency. `now` stays in the list even when it is not one of the usual ones. */
export function AgencySelect({ value, now, onChange, ...ids }: { value: string; now?: string; onChange: (agency: string) => void; disabled?: boolean; id?: string; 'aria-describedby'?: string }) {
  const choices = [...new Set([...(now ? [now] : []), ...AGENCIES])];
  return (
    <select {...ids} value={value} onChange={(e) => onChange(e.target.value)} className="control">
      {choices.map((agency) => (
        <option key={agency} value={agency}>
          {agencyName(agency)}
        </option>
      ))}
    </select>
  );
}
