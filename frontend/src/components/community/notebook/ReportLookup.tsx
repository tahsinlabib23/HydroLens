import { useState } from 'react';
import { api } from '../../../api/client';
import { say } from '../../../i18n/localise';
import { longDate } from '../../../utils/format';
import { latinDigits } from '../../../utils/numbers';
import { myReportCodes } from '../../../utils/outbox';
import { Field } from '../../ui/Field';
import { Row, SectionTitle } from './Page';
import { Progress } from './ReviewState';

/** What became of a report, for the person who has its code. Codes sent from this browser are offered to press. */
export function ReportLookup() {
  const [text, setText] = useState('');
  const [answer, setAnswer] = useState<{ code: string; progress: string; day: string } | null>(null);
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const mine = myReportCodes();

  const look = async (typed: string) => {
    const code = latinDigits(typed).replace(/[\s-]/g, '').toUpperCase();
    setAnswer(null);
    setProblem(undefined);
    if (!/^[0-9A-F]{8}$/.test(code)) {
      setProblem(say('The code has 8 letters and digits, for example 3F9A01BC.', 'কোডে ৮টি অক্ষর ও সংখ্যা থাকে, যেমন 3F9A01BC।'));
      return;
    }
    setBusy(true);
    try {
      const found = await api.getReportProgress(code);
      setAnswer({ code, progress: found.progress, day: found.sent_on });
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Row className="pb-20" id="my-report">
      <SectionTitle intro={say('Every report gets a code when it is sent. It shows how far the officials are, never the note, photo or name.', 'রিপোর্ট পাঠালে একটি কোড পাওয়া যায়। কোড দিয়ে কাজ কত দূর এগোল দেখা যায়, লেখা, ছবি বা নাম নয়।')}>{say('What happened to my report?', 'আমার রিপোর্টের কী হলো?')}</SectionTitle>
      <form
        noValidate
        className="mt-5 flex max-w-md items-start gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void look(text);
        }}
      >
        <Field label={say('Report code', 'রিপোর্টের কোড')} error={problem} className="min-w-0 flex-1">
          {(ids) => <input {...ids} value={text} onChange={(e) => setText(e.target.value)} placeholder="3F9A01BC" autoCapitalize="characters" autoComplete="off" spellCheck={false} maxLength={12} className="control font-mono uppercase" />}
        </Field>
        <button type="submit" disabled={busy} className="btn btn-primary mt-[27px] shrink-0">
          {say('Look', 'দেখুন')}
        </button>
      </form>
      {mine.length > 0 && (
        <p className="mt-3 flex flex-wrap items-center gap-2 text-sm text-mist">
          {say('Sent from here:', 'এখান থেকে পাঠানো:')}
          {mine.map((code) => (
            <button key={code} type="button" translate="no" disabled={busy} onClick={() => void look(code)} className="btn btn-sm btn-quiet !min-h-[40px] font-mono">
              {code}
            </button>
          ))}
        </p>
      )}
      <div role="status">
        {answer && (
          <div className="mt-5 border-l-2 border-sand pl-4">
            <p className="text-sm text-mist">
              <span translate="no" className="font-mono font-semibold text-foam">{answer.code}</span>, {say('sent', 'পাঠানো')} {longDate(answer.day)}
            </p>
            <Progress progress={answer.progress} className="mt-1 !text-base" />
          </div>
        )}
      </div>
    </Row>
  );
}
