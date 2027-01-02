import { useEffect, useState } from 'react';
import { PenLine } from 'lucide-react';
import { Measurements } from '../components/community/notebook/Measurements';
import { Overview } from '../components/community/notebook/Overview';
import { NotebookPage } from '../components/community/notebook/Page';
import { ReportLookup } from '../components/community/notebook/ReportLookup';
import { Reports } from '../components/community/notebook/Reports';
import { SmsPreview } from '../components/community/notebook/SmsPreview';
import { WatchZones } from '../components/community/notebook/WatchZones';
import { WaitingReports } from '../components/community/notebook/WaitingReports';
import { StageHeader } from '../components/shell/StageHeader';
import { say } from '../i18n/localise';
import { useWorkspace } from '../state/Workspace';

/** The field notebook of a place: what people saw, where officials keep watch, what was measured, and how to warn others. */
export default function CommunityStage() {
  const { activeRegionId, openDialog, reloadObservations } = useWorkspace();
  const [pointed, setPointed] = useState<string | null>(null);
  const [wanted, setWanted] = useState<{ id: string } | null>(null);
  useEffect(() => setWanted(null), [activeRegionId]);
  // somebody may have reported since the map asked
  useEffect(() => reloadObservations(), [reloadObservations]);

  return (
    <>
      <StageHeader title={say('Field notebook', 'মাঠের খাতা')} intro={say('What people saw at the water, written down where and when they saw it.', 'পানির ধারে মানুষ যা দেখেছেন: কোথায়, কবে, তাঁদের কথায়।')}>
        <button type="button" onClick={() => openDialog('report')} className="btn btn-primary w-full sm:w-auto">
          <PenLine className="h-[18px] w-[18px]" aria-hidden="true" />
          {say('Write a report', 'রিপোর্ট লিখুন')}
        </button>
      </StageHeader>
      <div className="mx-auto grid max-w-[1240px] gap-x-10 gap-y-10 px-5 pt-4 sm:px-8 lg:grid-cols-[minmax(0,1fr)_270px] xl:gap-x-14 xl:grid-cols-[minmax(0,1fr)_330px]">
        <aside className="lg:order-2">
          <div className="lg:sticky lg:top-2">
            <Overview pointed={pointed} onPick={(id) => setWanted({ id })} />
          </div>
        </aside>
        <NotebookPage key={activeRegionId}>
          <WaitingReports />
          <Reports onPoint={setPointed} wanted={wanted} />
          <ReportLookup />
          <WatchZones />
          <Measurements />
        </NotebookPage>
      </div>
      <SmsPreview />
    </>
  );
}
