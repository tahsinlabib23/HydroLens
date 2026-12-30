import { CartesianGrid, Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { localise, say } from '../../i18n/localise';
import { useWorkspace } from '../../state/Workspace';
import { longDate } from '../../utils/format';
import { ChartTable } from '../common/ChartTable';
import { monthName } from '../map/workspace/timelineAxis.ts';
import { axis, cursor, grid, SERIES } from '../ui/chart';
import { ChartTip } from '../ui/ChartTip';
import { commonRange, lastAndYearBefore, wetSpans, type Measure, type MonthReading } from './historyData.ts';

const QUESTIONS: Array<{ of: Measure; colour: string; title: () => string; index: () => string; read: () => string }> = [
  {
    of: 'water',
    colour: SERIES[0],
    title: () => say('Is there water?', 'পানি আছে?'),
    index: () => say('Water index (MNDWI)', 'পানির সূচক (MNDWI)'),
    read: () => say('Above 0 usually means water, below 0 land.', '০-এর ওপরে সাধারণত পানি, নিচে মাটি।'),
  },
  {
    of: 'plants',
    colour: SERIES[3],
    title: () => say('Are there plants?', 'গাছপালা আছে?'),
    index: () => say('Plant index (NDVI)', 'গাছপালার সূচক (NDVI)'),
    read: () => say('Above 0.3 means green plants: crops, trees or water hyacinth. Near 0 is bare ground.', '০.৩-এর ওপরে সবুজ গাছপালা: ফসল, গাছ বা কচুরিপানা। ০-এর কাছে খালি মাটি।'),
  },
  {
    of: 'bare',
    colour: SERIES[1],
    title: () => say('Is it bare or built on?', 'খালি বা নির্মিত?'),
    index: () => say('Built-up index (NDBI)', 'নির্মাণের সূচক (NDBI)'),
    read: () => say('Above 0 often means buildings, sand or dry ground.', '০-এর ওপরে প্রায়ই ভবন, বালু বা শুকনো মাটি।'),
  },
];

const LABEL_PX = 46;

/** One chart for each question, under the same months and with the same scale, so they can be read together. */
export function HistoryCharts({ readings, ofSpot }: { readings: MonthReading[]; ofSpot: boolean }) {
  const { lang } = useWorkspace();
  const rows = readings.map((r, x) => ({ ...r, x }));
  const range = commonRange(readings);
  const month = (period: string, withYear = true) => monthName(new Date(`${period}-15T00:00:00Z`).getTime(), lang, withYear);
  const ticks = rows.filter((r) => ['01', '04', '07', '10'].includes(r.period.slice(5))).map((r) => r.x);
  const gaps = rows.filter((r) => r.gap);
  const weak = rows.some((r) => r.weak);
  const why = (r: MonthReading) =>
    r.gap === 'no-picture' ? say('no picture this month', 'এ মাসে ছবি নেই') : r.gap === 'failed' ? say('the picture could not be read', 'ছবি পড়া যায়নি') : say('hidden by cloud', 'মেঘে ঢাকা');

  return (
    <div>
      {QUESTIONS.map((q, i) => {
        const latest = lastAndYearBefore(readings, q.of);
        const last = i === QUESTIONS.length - 1;
        return (
          <section key={q.of} className="grid gap-x-10 border-t border-hair py-5 first:border-t-0 first:pt-0 lg:grid-cols-[270px_minmax(0,1fr)]">
            <div className="text-sm leading-relaxed text-mist">
              <h4 className="text-lg font-bold leading-snug tracking-[-0.01em] text-foam">{q.title()}</h4>
              <p className="mt-1 flex items-center gap-2 text-xs font-semibold">
                <span aria-hidden="true" className="h-0.5 w-4 rounded-full" style={{ background: q.colour }} />
                {q.index()}
              </p>
              <p className="mt-1.5 text-xs leading-relaxed">{q.read()}</p>
              {latest && (
                <p className="tabular mt-2 text-xs text-foam">
                  {month(latest.last.period)}: <strong>{latest.last[q.of]!.toFixed(2)}</strong>
                  {latest.before && (
                    <span className="text-mist">{say(`, a year before ${latest.before[q.of]!.toFixed(2)}`, `, এক বছর আগে ${latest.before[q.of]!.toFixed(2)}`)}</span>
                  )}
                </p>
              )}
            </div>
            <div className={`min-w-0 max-lg:mt-3 ${last ? 'h-[188px]' : 'h-[169px]'}`}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={rows} syncId="review-history" accessibilityLayer margin={{ top: 6, right: 8, bottom: last ? 0 : 9, left: 0 }} title={`${q.title()} ${q.index()}`}>
                  <defs>
                    <pattern id={`gap-${q.of}`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                      <path d="M1 0V6" stroke="#b7c8c6" strokeOpacity="0.28" strokeWidth="1.4" />
                    </pattern>
                  </defs>
                  {wetSpans(readings).map(([a, b]) => (
                    <ReferenceArea key={a} x1={a - 0.5} x2={b + 0.5} fill="#00a9b7" fillOpacity={0.1} ifOverflow="hidden" />
                  ))}
                  {gaps.map((r) => (
                    <ReferenceArea key={r.period} x1={r.x - 0.5} x2={r.x + 0.5} fill={`url(#gap-${q.of})`} fillOpacity={1} ifOverflow="hidden" />
                  ))}
                  <CartesianGrid {...grid} />
                  <XAxis {...axis} type="number" dataKey="x" domain={[-0.5, rows.length - 0.5]} ticks={ticks} interval="preserveStartEnd" minTickGap={14} hide={!last} tickFormatter={(x: number) => (rows[x] ? month(rows[x].period, rows[x].period.endsWith('-01')) : '')} />
                  <YAxis {...axis} axisLine={false} width={LABEL_PX} interval={0} domain={range} ticks={[range[0], 0, range[1]]} tickFormatter={(v: number) => String(localise(v.toString()))} />
                  <ReferenceLine y={0} stroke="rgba(255,255,255,0.4)" />
                  <Tooltip
                    cursor={cursor}
                    content={
                      <ChartTip
                        title={(point: MonthReading) => `${month(point.period)}${point.date ? `, ${say('picture of', 'ছবি')} ${longDate(point.date)}` : ''}`}
                        format={(v, row) => (v == null ? null : String(localise(`${Number(v).toFixed(2)}${row.payload.weak ? say(` (from ${Math.round(row.payload.seen)}% of the area)`, ` (এলাকার ${Math.round(row.payload.seen)}% থেকে)`) : ''}`)))}
                      />
                    }
                  />
                  <Line
                    type="linear"
                    dataKey={q.of}
                    name={q.index()}
                    stroke={q.colour}
                    strokeWidth={2}
                    connectNulls={false}
                    isAnimationActive={false}
                    dot={(p: any) => (p.value == null || p.cy == null ? <g key={p.key} /> : <circle key={p.key} cx={p.cx} cy={p.cy} r={3.5} fill={p.payload.weak ? '#04100f' : q.colour} stroke={q.colour} strokeWidth={1.8} />)}
                    activeDot={{ r: 5.5, stroke: '#04100f', strokeWidth: 2 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </section>
        );
      })}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-hair pt-3 text-xs text-mist">
        <span className="flex items-center gap-2">
          <span aria-hidden="true" className="h-3 w-5 rounded-sm bg-accent-soft" />
          {say('Monsoon, June to October', 'বর্ষা, জুন থেকে অক্টোবর')}
        </span>
        {gaps.length > 0 && (
          <span className="flex items-center gap-2">
            <span aria-hidden="true" className="h-3 w-5 rounded-sm bg-[repeating-linear-gradient(135deg,rgba(183,200,198,0.35)_0_1.5px,transparent_1.5px_5px)]" />
            {say('No reading: cloud, or no picture', 'মান নেই: মেঘ, বা ছবি নেই')}
          </span>
        )}
        {weak && (
          <span className="flex items-center gap-2">
            <span aria-hidden="true" className="h-3 w-3 rounded-full border-2 border-mist" />
            {say('Hollow dot: less than half of the area was visible', 'ফাঁকা বিন্দু: এলাকার অর্ধেকের কম দেখা গেছে')}
          </span>
        )}
      </div>
      <div className="mt-3">
        <ChartTable
          lang={lang}
          caption={ofSpot ? say('Monthly satellite readings of this spot', 'এই জায়গার মাসিক স্যাটেলাইট মান') : say('Monthly satellite readings of the whole place', 'পুরো এলাকার মাসিক স্যাটেলাইট মান')}
          columns={[
            { key: 'month', label: say('Month', 'মাস') },
            { key: 'date', label: say('Picture of', 'ছবির তারিখ') },
            { key: 'water', label: say('Water index (MNDWI)', 'পানির সূচক (MNDWI)') },
            { key: 'plants', label: say('Plant index (NDVI)', 'গাছপালার সূচক (NDVI)') },
            { key: 'bare', label: say('Built-up index (NDBI)', 'নির্মাণের সূচক (NDBI)') },
            { key: 'waterShare', label: say('Water, share of the visible area (%)', 'পানি, দৃশ্যমান অংশের (%)') },
            { key: 'seen', label: say('Visible area (%)', 'দৃশ্যমান অংশ (%)') },
          ]}
          rows={rows.map((r) => ({ month: month(r.period), date: r.gap ? why(r) : longDate(r.date), water: r.water, plants: r.plants, bare: r.bare, waterShare: r.waterShare, seen: r.seen }))}
        />
      </div>
    </div>
  );
}
