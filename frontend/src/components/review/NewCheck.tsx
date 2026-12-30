import { useEffect, useState } from 'react';
import { say } from '../../i18n/localise';
import { useWorkspace } from '../../state/Workspace';
import { Choice } from '../ui/Choice';
import { AutoCheck } from './AutoCheck';
import { JobPanel } from './JobPanel';
import { checkJob } from './jobStore';
import { OwnPictures } from './OwnPictures';

type Way = 'auto' | 'own';

/** Compare new pictures: the server chooses two, or the person does. */
export function NewCheck() {
  const { activeRegion, openNewCheck, selectedAnalysisId, runAiCheck } = useWorkspace();
  const [way, setWay] = useState<Way>('auto');
  const job = checkJob.use();

  // a finished check is opened once, also when it was finished while the person was on another screen
  useEffect(() => {
    if (job?.state !== 'done' || job.opened || !job.analysisId) return;
    checkJob.markOpened();
    openNewCheck(job.regionId, job.analysisId);
  }, [job, openNewCheck]);

  // the AI's answer was ordered with the check: fetch it as soon as the check is on the screen
  useEffect(() => {
    if (job?.state !== 'done' || !job.wantsAi || !job.analysisId || selectedAnalysisId !== job.analysisId) return;
    // a moment later: the change of check first clears the previous answer
    const soon = setTimeout(() => {
      checkJob.markAsked();
      void runAiCheck();
    }, 50);
    return () => clearTimeout(soon);
  }, [job, selectedAnalysisId, runAiCheck]);

  return (
    <>
      <Choice
        label={say('Who chooses the pictures', 'কে ছবি বাছবে')}
        value={way}
        onChange={setWay}
        options={[
          { value: 'auto', label: say('Let HydroLens choose', 'HydroLens বেছে নিক') },
          { value: 'own', label: say('Choose the pictures yourself', 'নিজে ছবি বাছুন') },
        ]}
        className="max-[480px]:[&_button]:!px-3.5 max-[480px]:[&_button]:!text-[13px]"
      />
      <div className="mt-7">
        {way === 'auto' ? <AutoCheck key={activeRegion?.id} /> : <OwnPictures key={activeRegion?.id} />}
      </div>
      <JobPanel className="mt-7" />
    </>
  );
}
