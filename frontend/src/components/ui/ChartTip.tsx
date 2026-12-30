import { localise } from '../../i18n/localise';

interface Row {
  name?: string | number;
  value?: unknown;
  color?: string;
  dataKey?: unknown;
  payload?: any;
}

/** The box that follows the pointer over a chart: the value first, then what it is. Use as <Tooltip content={<ChartTip … />} />. */
export function ChartTip({
  active,
  label,
  payload,
  title,
  format,
}: {
  active?: boolean;
  label?: string | number;
  payload?: Row[];
  /** The heading, from the point under the pointer. Default: the axis label. */
  title?: (point: any, label: string | number | undefined) => string;
  /** The value with its unit; return null to leave a row out. */
  format?: (value: any, row: Row) => string | null;
}) {
  const rows = (payload || [])
    .map((row) => ({ row, text: format ? format(row.value, row) : row.value == null ? null : String(row.value) }))
    .filter((r) => r.text !== null);
  if (!active || !rows.length) return null;
  return (
    <div className="rounded-xl border border-line bg-[rgba(8,24,27,0.97)] px-3.5 py-2.5 text-xs shadow-dock">
      <div className="mb-1 font-semibold text-mist">{title ? title(rows[0].row.payload, label) : localise(label)}</div>
      {rows.map(({ row, text }, i) => (
        <div key={i} className="flex items-center gap-2 leading-5">
          <span aria-hidden="true" className="h-0.5 w-3 shrink-0 rounded-full" style={{ background: row.color }} />
          <strong className="tabular text-sm text-foam">{text}</strong>
          <span className="text-mist">{localise(row.name)}</span>
        </div>
      ))}
    </div>
  );
}
