import type { ReactNode } from 'react';
import { say } from '../../i18n/localise';
import { useWorkspace } from '../../state/Workspace';
import type { AnalysisSummary } from '../../types/canalwatch';
import { radarFilled } from '../compare/words';
import { ComparedBar } from '../map/workspace/ChangeFigures';
import { isRadar } from './scenePicture';
import { seasonGap } from './scenes.ts';

/** Rivers rise and fall by metres within six weeks. */
const OTHER_SEASON_DAYS = 45;

/** What makes this comparison weaker, in plain words. The server's own status and notes stand below in full. */
export function CheckWarnings({ check }: { check: AnalysisSummary }) {
  const { lang, activeRegion } = useWorkspace();
  const compared = check.data_quality?.area_coverage_percent;
  const gap = seasonGap(check.before?.datetime, check.after?.datetime);
  const radar = isRadar(check.before);
  const byRadar = check.data_quality?.radar_valid_overlap_percent;
  const caution = lang === 'bn' ? activeRegion?.caution_bn || activeRegion?.caution : activeRegion?.caution;
  const notes: ReactNode[] = [
    gap > OTHER_SEASON_DAYS && say('The two pictures are from different times of the year. The river rises and falls with the season, so part of the change may be only that.', 'দুটি ছবি বছরের আলাদা সময়ের। ঋতুর সাথে নদীর পানি বাড়ে-কমে, তাই কিছু বদল শুধু সে কারণেই হতে পারে।'),
    radar && say('This check used radar only. Wind on the water and wet fields can look like a change.', 'এই পর্যবেক্ষণে শুধু রাডার ব্যবহার হয়েছে। পানিতে বাতাস বা ভেজা জমিও বদলের মতো দেখাতে পারে।'),
    radar && typeof byRadar === 'number' && byRadar < 90 && say(`Radar saw only ${Math.round(byRadar)}% of the area on both days.`, `দুই দিনেই রাডার এলাকার মাত্র ${Math.round(byRadar)}% দেখেছে।`),
    caution,
  ].filter(Boolean);
  return (
    <div className="space-y-3.5">
      {!radar && typeof compared === 'number' && <ComparedBar percent={Math.round(compared)} radar={radarFilled(check)} />}
      {notes.map((note, i) => (
        <p key={i} className="text-sm leading-relaxed text-place-text">
          {note}
        </p>
      ))}
      <p className="text-sm leading-relaxed text-mist">
        {say('Nobody has checked this result on the ground yet. Use it to decide where to go and look.', 'এই ফল এখনো কেউ মাঠে যাচাই করেননি। কোথায় গিয়ে দেখবেন, তা ঠিক করতে এটি ব্যবহার করুন।')}
      </p>
    </div>
  );
}

/** The limits of a check: the main ones in both languages, then the server's own list word for word. */
export function CheckNotes({ check }: { check: AnalysisSummary }) {
  const own = check.limitations || [];
  const dot = check.before?.collection?.startsWith('landsat') ? 30 : 10;
  return (
    <>
      <ul className="list-disc space-y-1 pl-4">
        <li>{say('It shows where the pictures differ, not why. Cloud, tide, plants, mud and buildings can all look like a change.', 'ছবি কোথায় আলাদা তা দেখায়, কেন তা নয়। মেঘ, জোয়ার, গাছপালা, কাদা ও ভবন সবই বদলের মতো দেখাতে পারে।')}</li>
        <li>{say(`Anything narrower than about ${dot} metres can be missed.`, `প্রায় ${dot} মিটারের চেয়ে সরু কিছু ধরা না-ও পড়তে পারে।`)}</li>
        <li>{say('The rules for water and land have not been tested against measurements at this place.', 'পানি ও মাটি আলাদা করার নিয়ম এই এলাকার মাপজোখের সাথে মিলিয়ে দেখা হয়নি।')}</li>
        <li>{say('It is not a survey, a forecast or proof for a court.', 'এটি জরিপ, পূর্বাভাস বা আদালতের প্রমাণ নয়।')}</li>
      </ul>
      {own.length > 0 && (
        <details className="mt-2">
          <summary className="w-fit font-semibold text-mist hover:text-foam max-[720px]:py-2">{say(`The server's ${own.length} technical notes`, `সার্ভারের ${own.length}টি কারিগরি নোট (ইংরেজিতে)`)}</summary>
          <ul lang="en" className="mt-1.5 list-disc space-y-1 pl-4">
            {own.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}
