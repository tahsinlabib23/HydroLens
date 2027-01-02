import { useState } from 'react';
import { CloudOff, RotateCw, Trash2 } from 'lucide-react';
import { say } from '../../../i18n/localise';
import { useWorkspace } from '../../../state/Workspace';
import { bdDateTime, longDate } from '../../../utils/format';
import { forget, problemOf, sendAgain, type WaitingReport } from '../../../utils/outbox';
import { inOneLanguage, kindName } from '../reportKinds';
import { Row } from './Page';

/** Reports written without a connection, of every place: they are on this device only until they are sent. */
export function WaitingReports() {
  const { waitingReports } = useWorkspace();
  if (!waitingReports.length) return null;
  return (
    <Row margin={<CloudOff className="ml-auto mt-1 h-6 w-6 text-place" aria-hidden="true" />} className="pb-14">
      <h2 className="text-xl font-extrabold tracking-[-0.01em] text-foam">{say(`Waiting to be sent: ${waitingReports.length}`, `পাঠানোর অপেক্ষায়: ${waitingReports.length}টি`)}</h2>
      <p className="mt-1.5 max-w-[56ch] text-sm leading-relaxed text-mist">{say('They are only on this device until they are sent. That happens by itself when there is a connection.', 'পাঠানো না হওয়া পর্যন্ত এগুলো শুধু এই যন্ত্রে আছে। সংযোগ পেলে নিজে থেকেই চলে যাবে।')}</p>
      <ul className="mt-4 border-t border-line">
        {waitingReports.map((report) => (
          <Waiting key={report.key} report={report} />
        ))}
      </ul>
    </Row>
  );
}

function Waiting({ report }: { report: WaitingReport }) {
  const [sure, setSure] = useState(false);
  return (
    <li className="border-b border-hair py-4">
      <p className="text-[15px] font-bold text-foam">
        {kindName(String(report.payload.category))} <span className="font-medium text-mist">· {report.regionLabel}</span>
      </p>
      <p className="mt-1 whitespace-pre-wrap break-words text-sm text-mist">{inOneLanguage(String(report.payload.note ?? ''))}</p>
      <p className="tabular mt-1 text-xs text-haze">
        {say('Written', 'লেখা হয়েছে')} {longDate(report.savedAt)}, {bdDateTime(report.savedAt).slice(11)}
        {report.photo && !report.savedId && `, ${say('with a photo', 'ছবিসহ')}`}
      </p>
      {report.savedId && <p className="mt-2 text-sm leading-relaxed text-foam">{say('The report has arrived. Only its photo is still waiting here.', 'রিপোর্টটি পৌঁছেছে। শুধু ছবিটি এখানে অপেক্ষায় আছে।')}</p>}
      {report.problem && (
        <p role="alert" className="mt-2 text-sm leading-relaxed text-loss-text">
          {say('The server did not take it:', 'সার্ভার এটি নেয়নি:')} {problemOf(report)}
        </p>
      )}
      <div className="mt-2.5 flex flex-wrap gap-2">
        {sure ? (
          <>
            <button type="button" onClick={() => void forget(report.key)} className="btn btn-sm btn-light !min-h-[40px]">
              {say('Yes, delete it', 'হ্যাঁ, মুছুন')}
            </button>
            <button type="button" onClick={() => setSure(false)} className="btn btn-sm btn-quiet !min-h-[40px]">
              {say('Keep it', 'রেখে দিন')}
            </button>
          </>
        ) : (
          <>
            {report.problem && (
              <button type="button" onClick={() => void sendAgain(report.key)} className="btn btn-sm btn-light !min-h-[40px]">
                <RotateCw className="h-4 w-4" aria-hidden="true" />
                {say('Send again', 'আবার পাঠান')}
              </button>
            )}
            <button type="button" onClick={() => setSure(true)} className="btn btn-sm btn-quiet !min-h-[40px]">
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              {report.savedId ? say('Delete the photo', 'ছবিটি মুছুন') : say('Delete', 'মুছুন')}
            </button>
          </>
        )}
      </div>
    </li>
  );
}
