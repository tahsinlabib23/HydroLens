import { lazy, Suspense } from 'react';
import { useWorkspace } from '../../state/Workspace';
import { Guard } from './Guard';
import { MoreSheet } from './MoreSheet';

const ReportSheet = lazy(() => import('../community/ReportSheet').then((m) => ({ default: m.ReportSheet })));
const EvidenceModal = lazy(() => import('../reports/EvidenceModal').then((m) => ({ default: m.EvidenceModal })));
const ExecutiveBriefModal = lazy(() => import('../reports/ExecutiveBriefModal').then((m) => ({ default: m.ExecutiveBriefModal })));
const HowToGuide = lazy(() => import('../layout/HowToGuide').then((m) => ({ default: m.HowToGuide })));
const PrivacyDialog = lazy(() => import('../layout/PrivacyDialog').then((m) => ({ default: m.PrivacyDialog })));
const OpenDataDialog = lazy(() => import('../reports/OpenDataDialog').then((m) => ({ default: m.OpenDataDialog })));
const GuidedTourOverlay = lazy(() => import('../layout/GuidedTourOverlay').then((m) => ({ default: m.GuidedTourOverlay })));
const AssistantChat = lazy(() => import('../layout/AssistantChat').then((m) => ({ default: m.AssistantChat })));

/** Windows over the current screen. Their code is fetched when they are first opened. */
export function Overlays() {
  const { dialog, closeDialog, tourStep, setTourStep, assistantOpen, setAssistantOpen } = useWorkspace();
  return (
    <>
      <Guard name={dialog || 'dialog'} key={dialog} onClose={closeDialog}>
        <Suspense fallback={null}>
          {dialog === 'more' && <MoreSheet />}
          {dialog === 'report' && <ReportSheet />}
          {dialog === 'evidence' && <EvidenceModal />}
          {dialog === 'brief' && <ExecutiveBriefModal />}
          {dialog === 'guide' && <HowToGuide />}
          {dialog === 'privacy' && <PrivacyDialog />}
          {dialog === 'open-data' && <OpenDataDialog />}
        </Suspense>
      </Guard>
      <Guard name="tour" key={tourStep === null ? 'tour off' : 'tour on'} onClose={() => setTourStep(null)}>
        <Suspense fallback={null}>{tourStep !== null && <GuidedTourOverlay />}</Suspense>
      </Guard>
      <Guard name="assistant" quiet={!assistantOpen} onClose={() => setAssistantOpen(false)}>
        <Suspense fallback={null}>
          <AssistantChat />
        </Suspense>
      </Guard>
    </>
  );
}
