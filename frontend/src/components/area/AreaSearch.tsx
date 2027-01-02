import { useEffect, useRef, useState, type FormEvent } from 'react';
import { LocateFixed, Search } from 'lucide-react';
import { api, ApiError, type AreaBrief, type AreaPage } from '../../api/client';
import { say } from '../../i18n/localise';
import { Nothing, Problem, Waiting } from '../ui/Notes';
import { AreaList } from './AreaList';

/** Find a union, upazila or district by its name, or by where the reader stands. */
export function AreaSearch({ areaId, onOpen, onLocated }: { areaId: string | null; onOpen: (id: string) => void; onLocated: (area: AreaPage) => void }) {
  const [text, setText] = useState('');
  const [found, setFound] = useState<AreaBrief[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const turn = useRef(0); // only the last question may answer
  // whoever has opened an area or left the page no longer waits for the location
  useEffect(() => {
    setBusy(false);
    return () => void (turn.current += 1);
  }, [areaId]);

  const ask = async <T,>(question: () => Promise<T>, then: (answer: T) => void) => {
    const mine = ++turn.current;
    setBusy(true);
    setProblem(null);
    setFound(null);
    try {
      const answer = await question();
      if (mine === turn.current) then(answer);
    } catch (error) {
      if (mine === turn.current) setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      if (mine === turn.current) setBusy(false);
    }
  };
  const search = (e: FormEvent) => {
    e.preventDefault();
    const q = text.trim();
    if (q) void ask(() => api.searchAreas(q), setFound);
  };
  const locate = () => {
    if (!navigator.geolocation) {
      setProblem(say('This browser cannot give your location. Write the name instead.', 'এই ব্রাউজার আপনার অবস্থান দিতে পারে না। নাম লিখে খুঁজুন।'));
      return;
    }
    const position = () => new Promise<GeolocationPosition>((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: false, timeout: 15000, maximumAge: 300000 }));
    void ask(async () => {
      const p = await position().catch(() => {
        throw new Error(say('Your location could not be read. Allow it in the browser, or write the name instead.', 'আপনার অবস্থান জানা যায়নি। ব্রাউজারে অনুমতি দিন, অথবা নাম লিখে খুঁজুন।'));
      });
      return api.getAreaAt(p.coords.latitude, p.coords.longitude).catch((error) => {
        if (!(error instanceof ApiError) || error.code !== 'spot_outside') throw error;
        throw new Error(say('You seem to be outside Bangladesh. Write the name of a union, upazila or district instead.', 'মনে হচ্ছে আপনি বাংলাদেশের বাইরে আছেন। ইউনিয়ন, উপজেলা বা জেলার নাম লিখে খুঁজুন।'));
      });
    }, onLocated);
  };

  return (
    <div>
      <form role="search" onSubmit={search}>
        <label htmlFor="area-search" className="block text-sm font-bold text-foam">
          {say('Name of your union, upazila or district', 'আপনার ইউনিয়ন, উপজেলা বা জেলার নাম')}
        </label>
        <div className="mt-2.5 flex gap-2">
          <input id="area-search" value={text} onChange={(e) => setText(e.target.value)} maxLength={80} autoComplete="off" placeholder={say('For example Kazipur', 'যেমন কাজিপুর')} className="control min-w-0 flex-1" />
          <button type="submit" disabled={busy} className="btn btn-primary shrink-0">
            <Search className="h-[18px] w-[18px]" aria-hidden="true" />
            {say('Search', 'খুঁজুন')}
          </button>
        </div>
      </form>
      <button type="button" onClick={locate} disabled={busy} className="btn btn-quiet mt-2.5">
        <LocateFixed className="h-[18px] w-[18px]" aria-hidden="true" />
        {say('Use where I am now', 'আমি এখন যেখানে আছি')}
      </button>
      <p className="mt-2 text-xs leading-relaxed text-haze">{say('Your location is used only to find the union. It is not saved.', 'আপনার অবস্থান শুধু ইউনিয়ন খুঁজতে লাগে। জমা রাখা হয় না।')}</p>
      <div aria-live="polite">
        {busy && <Waiting className="mt-5">{say('Looking…', 'খোঁজা হচ্ছে…')}</Waiting>}
        {problem && <Problem className="mt-5" message={problem} />}
        {found?.length === 0 && <Nothing className="mt-5" title={say('Nothing found. Try the name of the upazila.', 'কিছু পাওয়া যায়নি। উপজেলার নাম লিখে দেখুন।')} />}
      </div>
      {found && found.length > 0 && (
        <section className="mt-6">
          <h2 className="border-b border-line pb-2 text-sm font-bold text-foam">{say('Which one?', 'কোনটি?')}</h2>
          <AreaList
            rows={found}
            onOpen={(id) => {
              setFound(null);
              onOpen(id);
            }}
          />
        </section>
      )}
    </div>
  );
}
