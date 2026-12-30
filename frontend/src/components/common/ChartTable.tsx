/** The numbers behind a chart, as a table a screen reader or keyboard user can read. Folded by default. */
export function ChartTable({
  caption,
  columns,
  rows,
  lang = 'en',
}: {
  caption: string;
  columns: Array<{ key: string; label: string }>;
  rows: Array<Record<string, unknown>>;
  lang?: 'en' | 'bn';
}) {
  if (!rows.length) return null;
  const fmt = (v: unknown) => (v == null || v === '' ? '—' : typeof v === 'number' ? (Object.is(v, -0) ? 0 : v).toLocaleString('en-US', { maximumFractionDigits: Math.abs(v) < 10 ? 3 : 1 }) : String(v));
  return (
    <details className="text-xs text-mist">
      <summary className="cursor-pointer font-semibold text-mist hover:text-foam w-fit py-1 max-sm:py-3">
        {lang === 'bn' ? 'সারণি হিসেবে দেখুন' : 'Show the numbers as a table'}
      </summary>
      <div className="mt-1 max-h-64 overflow-auto rounded-lg border border-line">
        <table className="w-full text-left">
          <caption className="sr-only">{caption}</caption>
          <thead className="bg-tide text-foam sticky top-0">
            <tr>
              {columns.map((c) => (
                <th key={c.key} scope="col" className="px-2 py-1 font-semibold">{c.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="border-t border-hair">
                {columns.map((c, j) =>
                  j === 0 ? (
                    <th key={c.key} scope="row" className="px-2 py-1 font-medium text-foam">{fmt(r[c.key])}</th>
                  ) : (
                    <td key={c.key} className="px-2 py-1 tabular-nums">{fmt(r[c.key])}</td>
                  )
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
