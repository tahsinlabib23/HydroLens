import { api } from '../../../api/client';
import { say } from '../../../i18n/localise';
import { useRemote } from '../../../state/useRemote';
import { longDate } from '../../../utils/format';
import { SourceLine } from '../../ui/Data';
import { Nothing, WhenReady } from '../../ui/Notes';
import { longTime, rainAmount } from '../words';

interface GaugeRow {
  upazila?: string;
  union?: string;
  observed_at_utc?: string | null;
  observed_at_raw?: string;
  rainfall_mm: number | null;
  match_level: string;
}

/** Two more views of the rain: the government's own gauges, and NASA's satellites. Asked for only when somebody opens them. */
export function OtherRain({ placeId }: { placeId: string }) {
  return (
    <div className="grid gap-x-14 gap-y-10 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
      <Gauges placeId={placeId} />
      <NasaRain placeId={placeId} />
    </div>
  );
}

function Gauges({ placeId }: { placeId: string }) {
  const gauges = useRemote<any>(`gauges ${placeId}`, () => api.getRainGauges(placeId));
  return (
    <section>
      <h4 className="text-lg font-bold tracking-[-0.01em] text-foam">{say('Government rain gauges', 'সরকারি বৃষ্টিমাপক')}</h4>
      <div className="mt-3">
        <WhenReady of={gauges} waiting={say('Asking the government website. This can take about 20 seconds.', 'সরকারি ওয়েবসাইট থেকে আনা হচ্ছে। প্রায় ২০ সেকেন্ড লাগতে পারে।')}>
          {(data) => {
            const rows: GaugeRow[] = data.observations ?? [];
            const inUpazila = data.upazila_match_status !== 'district_only' && data.exact_upazila_match_count > 0;
            return (
              <>
                {rows.length ? (
                  <>
                    <p className="text-sm leading-relaxed text-mist">
                      {inUpazila
                        ? say('Some of these gauges stand in the same upazila. How far they are from this place is not published.', 'এর কয়েকটি মাপক একই উপজেলায়। এই এলাকা থেকে কত দূরে, তা প্রকাশ করা হয় না।')
                        : say('No gauge in this upazila reports. These stand elsewhere in the same district and show the wider area only.', 'এই উপজেলার কোনো মাপকের তথ্য নেই। এগুলো একই জেলার অন্য জায়গায়, শুধু আশপাশের ধারণা দেয়।')}
                    </p>
                    <table className="mt-4 w-full text-left text-sm">
                      <caption className="sr-only">{say('Newest readings of the rain gauges', 'বৃষ্টিমাপকের সর্বশেষ মাপ')}</caption>
                      <thead className="text-xs text-haze">
                        <tr>
                          <th scope="col" className="pb-2 pr-3 font-semibold">{say('Gauge', 'মাপক')}</th>
                          <th scope="col" className="pb-2 pr-3 font-semibold">{say('Read at', 'মাপার সময়')}</th>
                          <th scope="col" className="pb-2 text-right font-semibold">{say('Rain', 'বৃষ্টি')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((row, i) => (
                          <tr key={i} className="border-t border-hair align-top">
                            <th scope="row" className="py-2.5 pr-3 font-semibold text-foam">
                              {[row.union, row.upazila].filter(Boolean).join(', ') || say('Not named', 'নাম নেই')}
                              <span className="block text-xs font-normal text-mist">{row.match_level === 'district_context' ? say('same district', 'একই জেলা') : say('same upazila', 'একই উপজেলা')}</span>
                            </th>
                            <td className="tabular py-2.5 pr-3 text-mist">{row.observed_at_utc ? longTime(row.observed_at_utc) : row.observed_at_raw || '–'}</td>
                            <td className="tabular py-2.5 text-right font-bold text-foam">{row.rainfall_mm === null || row.rainfall_mm === undefined ? '–' : `${rainAmount(row.rainfall_mm)} mm`}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </>
                ) : data.status === 'no_matching_stations' ? (
                  <Nothing title={say('No automatic gauge in this district reports at the moment', 'এই জেলার কোনো স্বয়ংক্রিয় মাপক এখন তথ্য দিচ্ছে না')} />
                ) : data.status === 'unknown_region' ? (
                  <Nothing title={say('Gauge readings are prepared only for the watched places', 'মাপকের তথ্য শুধু নজরদারির জায়গাগুলোর জন্য আনা হয়')} />
                ) : (
                  <Nothing title={say('The rain gauges could not be read', 'বৃষ্টিমাপকের তথ্য পড়া যায়নি')}>{data.notice}</Nothing>
                )}
                <SourceLine
                  className="mt-4"
                  source={say('BAMIS, Department of Agricultural Extension', 'BAMIS, কৃষি সম্প্রসারণ অধিদপ্তর')}
                  href={data.source_url}
                  dates={data.fetched_at_utc && say(`read on ${longDate(data.fetched_at_utc)}`, `${longDate(data.fetched_at_utc)} পড়া হয়েছে`)}
                  limits={say(
                    'The website does not say where exactly each gauge stands, so nobody can say which one is nearest. A gauge measures one spot; a shower can miss it. This is not a forecast or a warning.',
                    'কোন মাপক ঠিক কোথায় আছে, ওয়েবসাইটে তা লেখা নেই, তাই কোনটি সবচেয়ে কাছে তা বলা যায় না। একটি মাপক শুধু এক জায়গার বৃষ্টি মাপে, পাশের বৃষ্টি বাদ পড়তে পারে। এটি পূর্বাভাস বা সতর্কবার্তা নয়।',
                  )}
                />
              </>
            );
          }}
        </WhenReady>
      </div>
    </section>
  );
}

function NasaRain({ placeId }: { placeId: string }) {
  const nasa = useRemote<any>(`imerg ${placeId}`, () => api.getSatelliteRainfall(placeId));
  return (
    <section>
      <h4 className="text-lg font-bold tracking-[-0.01em] text-foam">{say('NASA rain satellites', 'NASA-র বৃষ্টির স্যাটেলাইট')}</h4>
      <div className="mt-3">
        <WhenReady of={nasa}>
          {(data) => {
            const week = data.recent_seven_day;
            const newest = data.latest;
            return data.status === 'available' ? (
              <>
                <p className="tabular text-3xl font-extrabold tracking-[-0.02em] text-foam">
                  {(week?.center_cell_total_mm ?? newest?.center_cell_mm_day) == null ? '–' : `${rainAmount(week?.center_cell_total_mm ?? newest.center_cell_mm_day)} mm`}
                </p>
                <p className="mt-1.5 text-sm leading-relaxed text-mist">
                  {week?.center_cell_total_mm != null
                    ? say(`in the seven days to ${longDate(week.end_date_utc)}`, `${longDate(week.end_date_utc)} পর্যন্ত সাত দিনে`)
                    : say(`on ${longDate(data.latest_date_utc)}, the newest day on this server. A full week is not there yet.`, `${longDate(data.latest_date_utc)}, এই সার্ভারের সর্বশেষ দিন। পুরো সপ্তাহের তথ্য এখনো নেই।`)}
                </p>
              </>
            ) : (
              <Nothing title={say('Not set up on this server', 'এই সার্ভারে চালু নেই')}>
                {data.status === 'unreadable_local_files'
                  ? say('The files are there but could not be read.', 'ফাইল আছে, কিন্তু পড়া যায়নি।')
                  : say('These files need a NASA account, which the operator of this server has to add. The daily rain above does not depend on them.', 'এই ফাইলের জন্য NASA-র অ্যাকাউন্ট লাগে, যা সার্ভারের পরিচালককে যোগ করতে হবে। উপরের প্রতিদিনের বৃষ্টি এর ওপর নির্ভর করে না।')}
              </Nothing>
            );
          }}
        </WhenReady>
      </div>
      {nasa.data && (
        <SourceLine
          className="mt-4"
          source="NASA GPM IMERG"
          href={nasa.data.dataset_url}
          unit={say(`one square of about ${nasa.data.grid_spacing_km_approx} km`, `প্রায় ${nasa.data.grid_spacing_km_approx} কিমির একটি ঘর`)}
          limits={say('A quick first estimate from space for a large square. It is not a rain gauge and not a warning.', 'মহাকাশ থেকে বড় একটি ঘরের দ্রুত, প্রাথমিক হিসাব। এটি বৃষ্টিমাপক নয়, সতর্কবার্তাও নয়।')}
        />
      )}
    </section>
  );
}
