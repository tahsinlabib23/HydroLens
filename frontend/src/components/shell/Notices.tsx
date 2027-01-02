import { WifiOff } from 'lucide-react';
import { say } from '../../i18n/localise';
import { useWorkspace } from '../../state/Workspace';

/** Messages that concern the whole app: no connection, and a finished scan while the user is on another screen. */
export function Notices() {
  const { apiOnline, checkConnection, placesState, reloadPlaces, finishedScan, openScan, dismissScan, scanError, clearScan, stage, goTo, sentLate, dismissSentLate } = useWorkspace();
  const offline = apiOnline === false || placesState === 'error';
  const failedScan = Boolean(scanError?.spot) && stage !== 'map'; // the map shows it on the card of the spot
  if (!offline && !finishedScan && !failedScan && !sentLate.length) return null;
  const box = 'glass sheet-in pointer-events-auto flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl !bg-[rgba(8,24,27,0.94)] px-4 py-3 text-sm shadow-dock';
  return (
    // on the map the lower edge belongs to the timeline and the drawing tools
    <div className={`pointer-events-none fixed inset-x-3 z-[60] flex flex-col items-center gap-2 print:hidden ${finishedScan && stage === 'map' ? 'top-[calc(var(--bar)+4px)]' : 'bottom-[calc(var(--dock)+8px)]'}`}>
      {offline && (
        <div role="alert" className={box}>
          <WifiOff className="h-4 w-4 shrink-0 text-place" aria-hidden="true" />
          <span>{say('No connection to the HydroLens server. Saved data cannot be shown.', 'HydroLens সার্ভারের সঙ্গে সংযোগ নেই। সংরক্ষিত তথ্য দেখানো যাচ্ছে না।')}</span>
          <button
            type="button"
            className="btn btn-sm btn-light"
            onClick={() => {
              checkConnection();
              reloadPlaces();
            }}
          >
            {say('Try again', 'আবার চেষ্টা করুন')}
          </button>
        </div>
      )}
      {sentLate.length > 0 && (
        <div role="status" className={box}>
          <span>
            {say('The report that was waiting has been sent. Code:', 'অপেক্ষায় থাকা রিপোর্ট পাঠানো হয়েছে। কোড:')}{' '}
            <strong translate="no" className="select-all">{sentLate.map((sent) => sent.code).join(', ')}</strong>
            {sentLate.some((sent) => sent.photoRefused) && ` ${say('A photo could not be used.', 'একটি ছবি নেওয়া যায়নি।')}`}
          </span>
          <button type="button" className="btn btn-sm btn-quiet" onClick={dismissSentLate}>
            {say('Close', 'বন্ধ করুন')}
          </button>
        </div>
      )}
      {finishedScan && (
        <div role="status" className={box}>
          <span>{say('Your satellite check is ready.', 'আপনার স্যাটেলাইট পর্যবেক্ষণ তৈরি।')}</span>
          <button type="button" className="btn btn-sm btn-primary" onClick={() => openScan(finishedScan)}>
            {say('Open it on the map', 'মানচিত্রে খুলুন')}
          </button>
          <button type="button" className="btn btn-sm btn-quiet" onClick={dismissScan}>
            {say('Later', 'পরে')}
          </button>
        </div>
      )}
      {failedScan && (
        <div role="alert" className={box}>
          <span>{say('Your satellite check could not be made.', 'আপনার স্যাটেলাইট পর্যবেক্ষণ করা যায়নি।')}</span>
          <button type="button" className="btn btn-sm btn-primary" onClick={() => goTo('map')}>
            {say('See why on the map', 'কারণ মানচিত্রে দেখুন')}
          </button>
          <button type="button" className="btn btn-sm btn-quiet" onClick={clearScan}>
            {say('Close', 'বন্ধ করুন')}
          </button>
        </div>
      )}
    </div>
  );
}
