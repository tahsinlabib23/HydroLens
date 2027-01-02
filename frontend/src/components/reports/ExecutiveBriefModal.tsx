import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Printer, X } from 'lucide-react';
import { api } from '../../api/client';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { say } from '../../i18n/localise';
import { useRemote } from '../../state/useRemote';
import { useWorkspace } from '../../state/Workspace';
import { dhakaIsoDate } from '../../utils/format';
import { useShownCheck } from '../map/workspace/useShownCheck';
import { Problem, Waiting } from '../ui/Notes';
import { BriefPage } from './BriefPage';
import { useMarkedAreas } from './useMarkedAreas';

/** One printable page about the open place, in English and Bangla. While it is open, only this page is printed. */
export function ExecutiveBriefModal() {
  const { activeRegion, activeModule, detailState, checksState, checksMessage, reloadChecks, closeDialog, openDialog } = useWorkspace();
  const { check, waiting, failed } = useShownCheck();
  const { shapes, failed: shapesFailed, retry: retryShapes } = useMarkedAreas();
  // the page needs the names of the place in both languages; the open place has them only in the language of the app
  const places = useRemote('places-as-saved', api.getRegions);
  const region = useMemo(() => {
    const saved = places.data?.find((r) => r.id === activeRegion?.id);
    return saved || (activeRegion && { ...activeRegion, label_bn: activeRegion.label_bn || activeRegion.label });
  }, [places.data, activeRegion]);
  const [drawnFor, setDrawnFor] = useState<string | null>(null);
  const sheet = useDialogFocus<HTMLDivElement>(true, closeDialog);

  const failure = checksState === 'error' ? checksMessage : failed ? say('The details of this check could not be loaded.', 'এই পর্যবেক্ষণের বিস্তারিত আনা যায়নি।') : null;
  const namesReady = places.state === 'ready' || places.state === 'error' || places.state === 'missing';
  const complete = Boolean(region) && namesReady && !failure && !waiting && checksState === 'ready' && (!check || detailState === 'ready');
  const page = `${region?.id}:${check?.id}`;
  const onDrawn = useCallback(() => setDrawnFor(page), [page]);
  const printable = complete && drawnFor === page && (!check || Boolean(shapes) || shapesFailed);

  // the name of the file when the page is saved as PDF
  const fileName = region ? `HydroLens ${region.label_en || region.label} ${dhakaIsoDate(check?.after?.datetime, '')}`.trim() : null;
  useEffect(() => {
    document.body.classList.add('printing-brief');
    const title = document.title;
    if (fileName) document.title = fileName;
    return () => {
      document.body.classList.remove('printing-brief');
      document.title = title;
    };
  }, [fileName]);

  return createPortal(
    <div
      className="brief-overlay fade-in fixed inset-0 z-[70] overflow-y-auto bg-[rgba(2,10,11,0.8)] backdrop-blur-[8px] sm:px-4"
      onPointerDown={(e) => e.target === e.currentTarget && closeDialog()}
    >
      <div ref={sheet} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="brief-title" className="brief-sheet mx-auto w-full max-w-[794px] pb-10 focus:outline-none print:pb-0">
        <div className="sticky top-0 z-10 -mx-1 mb-3 flex items-center gap-2 rounded-b-[20px] border border-t-0 border-line bg-[rgba(8,24,27,0.96)] px-3 pb-2.5 pt-[calc(10px+var(--safe-top,0px))] sm:gap-3 sm:px-4 print:hidden">
          <button type="button" onClick={() => openDialog('evidence')} className="btn-icon" aria-label={say('Back to the reports', 'রিপোর্টে ফিরে যান')} title={say('Back to the reports', 'রিপোর্টে ফিরে যান')}>
            <ArrowLeft className="h-5 w-5" aria-hidden="true" />
          </button>
          <div className="min-w-0 flex-1">
            <h2 id="brief-title" className="text-base font-extrabold leading-snug text-foam">
              {say('One-page summary', 'এক পাতার সারাংশ')}
            </h2>
            <p className="text-xs text-mist max-sm:hidden">{say('For a copy on your device, choose “Save as PDF” in the print window.', 'যন্ত্রে কপি রাখতে প্রিন্টের জানালায় “Save as PDF” বাছুন।')}</p>
          </div>
          <button type="button" data-autofocus onClick={() => window.print()} disabled={!printable} className="btn btn-primary whitespace-nowrap max-sm:!px-4">
            <Printer className="h-4 w-4" aria-hidden="true" />
            {say('Print or save', 'প্রিন্ট বা সংরক্ষণ')}
          </button>
          <button type="button" onClick={closeDialog} className="btn-icon" aria-label={say('Close', 'বন্ধ করুন')}>
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        {complete && shapesFailed && check && (
          <div className="mb-3 rounded-[20px] border border-line bg-[rgba(8,24,27,0.96)] p-5 print:hidden">
            <Problem message={say('The marked areas could not be loaded, so the picture on this page has no marks. The page says so when it is printed.', 'চিহ্নিত জায়গাগুলো আনা যায়নি, তাই এই পাতার ছবিতে কোনো চিহ্ন নেই। ছাপলে পাতায় সেটি লেখা থাকবে।')} onRetry={retryShapes} />
          </div>
        )}
        {complete && region ? (
          <div className="shadow-sheet print:shadow-none">
            <BriefPage region={region} module={region.module || activeModule} check={check} shapes={shapes} marksMissing={shapesFailed} onDrawn={onDrawn} />
          </div>
        ) : (
          <div className="rounded-[20px] border border-line bg-[rgba(8,24,27,0.96)] p-7">
            {failure ? <Problem message={failure} onRetry={reloadChecks} /> : <Waiting>{say('Setting the page…', 'পাতাটি সাজানো হচ্ছে…')}</Waiting>}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
