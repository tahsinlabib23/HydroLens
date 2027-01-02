import { useState } from 'react';
import { api, type ScannedPlace } from '../../../api/client';
import { say } from '../../../i18n/localise';
import { useRemote } from '../../../state/useRemote';
import { useWorkspace } from '../../../state/Workspace';
import { longDate } from '../../../utils/format';
import { useSending } from '../../account/useSending';
import { Nothing, WhenReady } from '../../ui/Notes';

const STATE: Record<ScannedPlace['state'], { words: [string, string]; tone: string }> = {
  waiting: { words: ['Waiting for approval', 'অনুমোদনের অপেক্ষায়'], tone: 'text-place-text' },
  listed: { words: ['On the list', 'তালিকায় আছে'], tone: 'text-leaf' },
  removed: { words: ['Removed', 'সরানো হয়েছে'], tone: 'text-haze' },
};

/** Places that visitors scanned: an official decides which ones everybody sees. */
export function ScannedPlaces() {
  const { reloadPlaces } = useWorkspace();
  const places = useRemote('scanned-places', api.getScannedPlaces);
  const { busy, error, send } = useSending();
  const [changing, setChanging] = useState<string | null>(null);
  const change = (id: string, listed: boolean) => {
    setChanging(id);
    void send(async () => {
      await api.setPlaceListed(id, listed);
      places.reload();
      reloadPlaces();
    });
  };
  return (
    <section aria-labelledby="scanned-title" className="mt-16">
      <h2 id="scanned-title" className="border-b-2 border-sand-deep pb-2.5 text-xl font-extrabold tracking-[-0.01em] text-foam">
        {say('Scanned places', 'স্ক্যান করা জায়গা')}
      </h2>
      <p className="mt-3 max-w-2xl text-sm leading-relaxed text-mist">
        {say(
          'A place a visitor scans is shown to everyone, and checked every week, only after you approve it. A removed place keeps its checks and cases.',
          'দর্শকের স্ক্যান করা জায়গা আপনি অনুমোদন করলে তবেই সবাই দেখে ও প্রতি সপ্তাহে পরীক্ষা হয়। সরানো জায়গার পরীক্ষা ও কেস রয়ে যায়।',
        )}
      </p>
      {error && (
        <p role="alert" className="mt-4 border-l-2 border-loss py-0.5 pl-3.5 text-sm leading-relaxed text-foam">
          {error}
        </p>
      )}
      <div className="mt-4">
        <WhenReady of={places}>
          {(rows) =>
            rows.length ? (
              <ul className="border-t border-hair">
                {rows.map((p) => {
                  const wait = busy && changing === p.id;
                  return (
                    <li key={p.id} className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-hair py-3.5">
                      <div className="min-w-[200px] flex-1">
                        <p className="text-[15px] font-bold text-foam">{say(p.label, p.label_bn || p.label)}</p>
                        <p className="tabular text-xs text-mist">
                          {say(p.district, p.district_bn || p.district)}, {longDate(p.created_at)}
                        </p>
                      </div>
                      <span className={`text-[13px] font-semibold ${STATE[p.state].tone}`}>{say(...STATE[p.state].words)}</span>
                      <div className="flex gap-2">
                        {p.state !== 'listed' && (
                          <button type="button" disabled={wait} onClick={() => change(p.id, true)} className="btn btn-sm btn-light !min-h-[40px]">
                            {p.state === 'waiting' ? say('Approve', 'অনুমোদন দিন') : say('Put back', 'ফিরিয়ে আনুন')}
                          </button>
                        )}
                        {p.state !== 'removed' && (
                          <button type="button" disabled={wait} onClick={() => change(p.id, false)} className="btn btn-sm btn-quiet !min-h-[40px]">
                            {say('Remove', 'সরান')}
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <Nothing title={say('No scanned places yet.', 'এখনো কোনো স্ক্যান করা জায়গা নেই।')} />
            )
          }
        </WhenReady>
      </div>
    </section>
  );
}
