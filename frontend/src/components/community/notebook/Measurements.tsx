import { useState } from 'react';
import { api } from '../../../api/client';
import { say } from '../../../i18n/localise';
import { useRemote } from '../../../state/useRemote';
import { useWorkspace } from '../../../state/Workspace';
import { longDate } from '../../../utils/format';
import { useCan } from '../../../utils/session';
import { WhenReady } from '../../ui/Notes';
import { MarginDate, Row, SectionTitle } from './Page';
import { RecordFile } from './RecordFile';
import { ReviewButtons, ReviewState } from './ReviewState';

/** The kinds the server takes, with the unit it asks for. */
const MEASURES: Record<string, [name: [string, string], unit: [string, string]]> = {
  water_level: [['Water level', 'পানির উচ্চতা'], ['m', 'মিটার']],
  discharge: [['Water passing per second', 'প্রতি সেকেন্ডে পানির প্রবাহ'], ['m³/s', 'ঘনমিটার/সেকেন্ড']],
  flow_velocity: [['Speed of the water', 'পানির গতি'], ['m/s', 'মিটার/সেকেন্ড']],
  rainfall: [['Rain in the gauge', 'বৃষ্টিমাপকে বৃষ্টি'], ['mm', 'মিলিমিটার']],
  soil_moisture_vwc_pct: [['Water in the soil', 'মাটিতে পানি'], ['% of volume', '% আয়তনে']],
  soil_ph: [['Soil pH', 'মাটির পিএইচ'], ['', '']],
  soil_ec: [['Salt in the soil', 'মাটির লবণাক্ততা'], ['dS/m', 'ডিএস/মিটার']],
  soil_organic_carbon: [['Organic carbon in the soil', 'মাটির জৈব কার্বন'], ['g/kg', 'গ্রাম/কেজি']],
  soil_clay: [['Clay in the soil', 'মাটিতে কাদা'], ['% of dry weight', '% শুকনো ওজনে']],
  soil_sand: [['Sand in the soil', 'মাটিতে বালু'], ['% of dry weight', '% শুকনো ওজনে']],
};
const FIRST_SHOWN = 6;

function MeasurementLine({ item, official, onReviewed }: { item: Record<string, any>; official: boolean; onReviewed: () => void }) {
  const [name, unit] = MEASURES[item.measurement_type] || [[item.measurement_type, item.measurement_type], [item.unit, item.unit]];
  const how = [
    item.method,
    item.instrument,
    item.depth_cm != null && say(`${item.depth_cm} cm deep`, `${item.depth_cm} সেমি গভীরে`),
    item.duration_minutes != null && say(`over ${item.duration_minutes} minutes`, `${item.duration_minutes} মিনিটে`),
    item.datum && say(`measured from ${item.datum}`, `শূন্য ধরা হয়েছে: ${item.datum}`),
  ].filter(Boolean);
  return (
    <div className="border-b border-hair py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <h3 className="text-base font-semibold text-foam">{say(...name)}</h3>
        <p className="tabular text-[22px] font-extrabold leading-none text-foam">
          {Number(item.value).toLocaleString('en-US', { maximumFractionDigits: 3 })} <span className="text-sm font-semibold text-mist">{say(...unit)}</span>
        </p>
      </div>
      <p className="mt-1.5 text-[13px] leading-relaxed text-mist">
        {how.join(' · ')}
        <span className="text-haze"> · {say('source', 'উৎস')}: {item.source}</span>
      </p>
      <div className="mt-1">
        <ReviewState status={item.status} />
      </div>
      {official && <ReviewButtons status={item.status} about={say(...name)} onSet={(status) => api.reviewMeasurement(item.id, status).then(onReviewed)} />}
    </div>
  );
}

export function Measurements() {
  const { activeRegion, activeRegionId, reloadObservations } = useWorkspace();
  const official = useCan('upazila_reviewer');
  const list = useRemote(activeRegionId && `measurements:${activeRegionId}`, () => api.getMeasurements(activeRegionId!));
  const [all, setAll] = useState(false);
  if (!activeRegion) return null;
  const count = list.data?.length || 0;

  return (
    <section aria-labelledby="measures-title" className="pb-20">
      <Row>
        <div id="measures-title">
          <SectionTitle
            intro={say(
              'Water levels, flow, rain and soil, measured by people with an instrument at a known spot. They stand beside the satellite results and do not change them.',
              'পানির উচ্চতা, স্রোত, বৃষ্টি ও মাটি: নির্দিষ্ট জায়গায় যন্ত্র দিয়ে মানুষ যা মেপেছেন। এগুলো স্যাটেলাইটের ফলের পাশে থাকে, ফল বদলায় না।',
            )}
          >
            {say('Field measurements', 'মাঠের মাপ')}
          </SectionTitle>
        </div>
      </Row>
      <div className="mt-6">
        {count > 0 ? (
          <ul>
            {list.data!.slice(0, all ? undefined : FIRST_SHOWN).map((item, i) => (
              <li key={item.id}>
                <Row margin={<div className="pt-4">{longDate(item.observed_at) !== longDate(list.data![i - 1]?.observed_at) && <MarginDate text={longDate(item.observed_at)} />}</div>}>
                  <MeasurementLine item={item} official={official} onReviewed={list.reload} />
                </Row>
              </li>
            ))}
          </ul>
        ) : (
          <Row>
            <WhenReady of={list}>{() => <p className="text-sm text-foam">{say('Nobody has handed in a measurement for this place yet.', 'এই এলাকার কোনো মাপ এখনো জমা পড়েনি।')}</p>}</WhenReady>
          </Row>
        )}
      </div>
      <Row className="pt-6">
        {count > FIRST_SHOWN && !all && (
          <button type="button" onClick={() => setAll(true)} className="btn btn-sm btn-quiet mb-6 !min-h-[40px]">
            {say(`Show all ${count}`, `সব ${count}টি দেখুন`)}
          </button>
        )}
        <h3 className="text-[15px] font-bold text-foam">{say('How to hand in measurements', 'মাপ কীভাবে জমা দেবেন')}</h3>
        <p className="mb-4 mt-1.5 max-w-[60ch] text-sm leading-relaxed text-mist">
          {official
            ? say(
                'Download the template and add one point for each measurement: what was measured, value, unit, time, method and source. Then upload the file. New records wait until they are marked as checked.',
                'টেমপ্লেট নামিয়ে প্রতিটি মাপের জন্য একটি বিন্দু যোগ করুন: কী মাপা হয়েছে, মান, একক, সময়, পদ্ধতি ও উৎস। তারপর ফাইলটি দিন। যাচাই করা পর্যন্ত নতুন মাপ অপেক্ষায় থাকে।',
              )
            : say(
                'Download the template and add one point for each measurement: what was measured, value, unit, time, method and source. Give the file to an official of this upazila, who can upload it here after logging in.',
                'টেমপ্লেট নামিয়ে প্রতিটি মাপের জন্য একটি বিন্দু যোগ করুন: কী মাপা হয়েছে, মান, একক, সময়, পদ্ধতি ও উৎস। ফাইলটি এই উপজেলার কর্মকর্তাকে দিন। তিনি লগইন করে এখানে জমা দিতে পারবেন।',
              )}
        </p>
        <RecordFile
          key={`m-${activeRegion.id}`}
          onUnsure={list.reload}
          template={api.fileUrl.measurementTemplate(activeRegion.id)}
          name={say('measurements', 'মাপ')}
          onFile={
            official
              ? async (collection) => {
                  const { imported_count: added } = await api.importMeasurements(activeRegion.id, collection);
                  list.reload();
                  return say(`${added} measurements handed in. They wait to be checked.`, `${added}টি মাপ জমা হয়েছে। যাচাইয়ের অপেক্ষায় আছে।`);
                }
              : undefined
          }
        />
        {official && (
          <div className="mt-8">
            <h3 className="text-[15px] font-bold text-foam">{say('Many places visited at once', 'একসঙ্গে অনেক জায়গা দেখে এলে')}</h3>
            <p className="mb-4 mt-1.5 max-w-[60ch] text-sm leading-relaxed text-mist">
              {say(
                'After a field campaign, hand in what was seen at each spot (open water, soil, buildings, weeds) in one file. The records appear above as reports. Once checked, they show how often the satellite result was right.',
                'মাঠ জরিপের পর প্রতিটি জায়গায় যা দেখা গেছে (খোলা পানি, মাটি, ঘর, কচুরিপানা) এক ফাইলে জমা দিন। এগুলো ওপরে রিপোর্ট হিসেবে দেখা যাবে। যাচাই হলে বোঝা যাবে স্যাটেলাইটের ফল কতবার ঠিক ছিল।',
              )}
            </p>
            <RecordFile
              key={`l-${activeRegion.id}`}
              onUnsure={reloadObservations}
              template={api.fileUrl.fieldLabelTemplate(activeRegion.id)}
              name={say('what was seen', 'যা দেখা গেছে')}
              onFile={async (collection) => {
                const { imported_count: added } = await api.importFieldLabels(activeRegion.id, collection);
                reloadObservations();
                return say(`${added} records handed in. They wait to be checked.`, `${added}টি তথ্য জমা হয়েছে। যাচাইয়ের অপেক্ষায় আছে।`);
              }}
            />
          </div>
        )}
      </Row>
    </section>
  );
}
