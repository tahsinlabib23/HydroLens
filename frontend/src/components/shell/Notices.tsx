import { useState } from 'react';
import { WifiOff } from 'lucide-react';
import { say } from '../../i18n/localise';
import { ABOUT_A_PLACE } from '../../state/route.ts';
import { useWorkspace } from '../../state/Workspace';
import { useReport } from '../community/report/reportStore';

/** Messages that concern the whole app: no connection, and a finished scan while the user is on another screen. */
export function Notices() {
  const { wantedPlace, askForPlaceAgain, placeId, activeRegion, apiOnline, checkConnection, placesState, reloadPlaces, finishedScan, openScan, dismissScan, scanError, clearScan, stage, goTo, sentLate, dismissSentLate, dialog, openDialog, drawMode } = useWorkspace();
  const offline = apiOnline === false;
  const noPlaces = !offline && placesState === 'error';
  // a link named a place that the server does not know, or could not be asked about
  const [readAbout, setReadAbout] = useState('');
  const lostPlace = !offline && ABOUT_A_PLACE.has(stage) && readAbout !== placeId && (wantedPlace === 'missing' || wantedPlace === 'error') ? wantedPlace : null;
  // the report window was closed while its report was on the way
  const report = useReport();
  const reportNews = dialog === 'report' || drawMode === 'report-point' ? null : report.stage === 'sent' || report.stage === 'waiting' || report.stage === 'photo-failed' ? report.stage : report.stage === 'writing' && report.trouble ? 'refused' : null;
  const failedScan = Boolean(scanError?.spot) && stage !== 'map'; // the map shows it on the card of the spot
  if (!offline && !noPlaces && !lostPlace && !finishedScan && !failedScan && !reportNews && !sentLate.length) return null;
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
      {reportNews && (
        <div role={reportNews === 'sent' ? 'status' : 'alert'} className={box}>
          <span>
            {reportNews === 'sent'
              ? say('Your report has been sent.', 'আপনার রিপোর্ট পাঠানো হয়েছে।')
              : reportNews === 'waiting'
                ? say('Your report is kept on this device until the server can be reached.', 'সার্ভারে পৌঁছানো না যাওয়া পর্যন্ত আপনার রিপোর্ট এই যন্ত্রে রাখা আছে।')
                : reportNews === 'photo-failed'
                  ? say('Your report has arrived, but its photo has not.', 'আপনার রিপোর্ট পৌঁছেছে, কিন্তু ছবিটি পৌঁছায়নি।')
                  : say('Your report could not be sent.', 'আপনার রিপোর্ট পাঠানো যায়নি।')}
          </span>
          <button type="button" className="btn btn-sm btn-light" onClick={() => openDialog('report')}>
            {say('Open the report', 'রিপোর্টটি খুলুন')}
          </button>
        </div>
      )}
      {noPlaces && (
        <div role="alert" className={box}>
          <span>{say('The list of places could not be loaded.', 'এলাকার তালিকা আনা যায়নি।')}</span>
          <button type="button" className="btn btn-sm btn-light" onClick={reloadPlaces}>
            {say('Try again', 'আবার চেষ্টা করুন')}
          </button>
        </div>
      )}
      {lostPlace && (
        <div role="alert" className={box}>
          <span>
            {lostPlace === 'error'
              ? say('The place in this link could not be loaded.', 'এই লিংকের এলাকাটি আনা যায়নি।')
              : activeRegion
                ? say(`The place in this link was not found. ${activeRegion.label} is open instead.`, `এই লিংকের এলাকাটি পাওয়া যায়নি। তার বদলে ${activeRegion.label} খোলা হয়েছে।`)
                : say('The place in this link was not found.', 'এই লিংকের এলাকাটি পাওয়া যায়নি।')}
          </span>
          <button type="button" className="btn btn-sm btn-light" onClick={lostPlace === 'error' ? askForPlaceAgain : () => setReadAbout(placeId)}>
            {lostPlace === 'error' ? say('Try again', 'আবার চেষ্টা করুন') : say('Close', 'বন্ধ করুন')}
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
