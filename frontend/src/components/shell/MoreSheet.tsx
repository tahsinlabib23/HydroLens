import { say } from '../../i18n/localise';
import type { StageId } from '../../state/route.ts';
import { useWorkspace } from '../../state/Workspace';
import { useSession } from '../../utils/session';
import { TEXT_SIZES } from '../../utils/viewMode';
import { Choice } from '../ui/Choice';
import { Sheet } from '../ui/Sheet';
import { DataStatus } from './DataStatus';
import { bendAt, LINE_WIDTH, riverPiece } from './riverLine';

/** Every screen as a stop along one river, from the wide view to the desk where cases are closed. */
export function MoreSheet() {
  const { stage, goTo, closeDialog, openDialog, setTourStep, setAssistantOpen, activeRegion, simple, setSimple, textSize, setTextSize } = useWorkspace();
  const { user } = useSession();
  const stops: Array<{ id: StageId; name: string; about: string }> = [
    { id: 'hero', name: say('Overview', 'সারসংক্ষেপ'), about: say('What HydroLens watches, and why', 'হাইড্রোলেন্স কী দেখে, কেন দেখে') },
    { id: 'globe', name: say('Pilots', 'জায়গা'), about: say('The watched places, from above', 'নজরদারির জায়গাগুলো, উপর থেকে') },
    { id: 'map', name: say('Map', 'মানচিত্র'), about: say('Marked changes, rivers, canals and ponds', 'চিহ্নিত বদল, নদী, খাল ও পুকুর') },
    { id: 'area', name: say('Find my area', 'আমার এলাকা'), about: say('The risk in your union, and the banks and ponds to check', 'আপনার ইউনিয়নে ঝুঁকি কতটা, কোন পাড় ও পুকুর দেখবেন') },
    { id: 'compare', name: say('Before / After', 'আগে / পরে'), about: say('Two satellite dates, one divider', 'দুই তারিখের ছবি পাশাপাশি') },
    { id: 'review', name: say('Satellite and AI review', 'স্যাটেলাইট ও এআই যাচাই'), about: say('Choose images, start a check, ask the AI for a second look', 'ছবি বাছুন, নতুন পর্যবেক্ষণ চালান, এআইয়ের মত নিন') },
    { id: 'hydrology', name: say('Water, land and rain', 'পানি, মাটি ও বৃষ্টি'), about: say('Rain, ground, 40 years of water, and how banks move', 'বৃষ্টি, মাটি, ৪০ বছরের পানি, তীরের সরে যাওয়া') },
    { id: 'community', name: say('Field notebook', 'মাঠের খাতা'), about: say('Reports and photos from people on the bank', 'নদীপাড়ের মানুষের খবর ও ছবি') },
    { id: 'ops', name: say('Official desk', 'কর্মকর্তার ডেস্ক'), about: say('Cases, field visits and records. Needs a login.', 'কেস, মাঠ পরিদর্শন ও নথি। লগইন লাগবে।') },
  ];
  const leave = (act: () => void) => () => {
    closeDialog();
    act();
  };
  const tools: Array<[string, () => void]> = [
    [say('Take the tour', 'ঘুরে দেখুন'), leave(() => setTourStep(0))],
    [say('How to read the map', 'মানচিত্র যেভাবে পড়বেন'), () => openDialog('guide')],
    [say('One-page summary to print', 'প্রিন্টের জন্য এক পাতার সারাংশ'), () => openDialog('brief')],
    [say('Ask the assistant', 'সহকারীকে জিজ্ঞেস করুন'), leave(() => setAssistantOpen(true))],
    [say('Open data', 'উন্মুক্ত তথ্য'), () => openDialog('open-data')],
    [say('Privacy', 'গোপনীয়তা'), () => openDialog('privacy')],
  ];
  return (
    <Sheet title={say('Go to', 'কোথায় যাবেন')} intro={activeRegion?.label} onClose={closeDialog} place="side">
      <nav aria-label={say('All screens', 'সব পাতা')}>
        <ul>
          {stops.map((stop, i) => {
            const here = stop.id === stage;
            return (
              <li key={stop.id} className="relative">
                <svg aria-hidden="true" viewBox={`0 0 ${LINE_WIDTH} 100`} preserveAspectRatio="none" className="absolute inset-y-0 left-0 h-full" style={{ width: LINE_WIDTH }}>
                  <path d={riverPiece(i, stops.length)} fill="#0b6d78" />
                </svg>
                <span
                  aria-hidden="true"
                  className={`absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 ${here ? 'border-foam bg-place' : 'border-[#081a1d] bg-accent-text'}`}
                  style={{ left: bendAt(i) }}
                />
                <button
                  type="button"
                  aria-current={here ? 'page' : undefined}
                  onClick={leave(() => goTo(stop.id))}
                  className="block min-h-[64px] w-full rounded-xl py-2.5 pl-[58px] pr-3 text-left transition-colors duration-200 hover:bg-white/5"
                >
                  <span className={`block text-[15px] font-bold leading-snug ${here ? 'text-place-text' : 'text-foam'}`}>{stop.name}</span>
                  <span className="mt-0.5 block text-xs leading-snug text-mist">{stop.about}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="mt-6 flex flex-col items-start border-t border-hair pt-4">
        {tools.map(([name, act]) => (
          <button key={name} type="button" onClick={act} className="min-h-[44px] w-full rounded-lg px-1 text-left text-sm font-semibold text-foam hover:text-accent-text">
            {name}
          </button>
        ))}
        <a href={`/lite?lang=${say('en', 'bn')}`} className="flex min-h-[44px] w-full items-center rounded-lg px-1 text-sm font-semibold text-foam hover:text-accent-text">
          {say('Light version for slow internet', 'ধীর ইন্টারনেটের জন্য হালকা সংস্করণ')}
        </a>
        {/* a page of the server, not a screen of this app */}
        <a href="/legacy" className="flex min-h-[44px] w-full items-center rounded-lg px-1 text-sm font-semibold text-foam hover:text-accent-text">
          {say('Open the old version', 'পুরোনো সংস্করণ খুলুন')}
        </a>
      </div>

      <div className="mt-4 space-y-5 border-t border-hair pt-5">
        <div>
          <h3 className="text-sm font-bold text-foam">{say('How much detail', 'কতটা বিস্তারিত')}</h3>
          <Choice
            label={say('How much detail', 'কতটা বিস্তারিত')}
            className="mt-2.5"
            value={simple ? 'simple' : 'expert'}
            onChange={(view) => setSimple(view === 'simple')}
            options={[
              { value: 'simple', label: say('Simple', 'সহজ') },
              { value: 'expert', label: say('Expert', 'বিশেষজ্ঞ') },
            ]}
          />
          <p className="mt-2 text-xs leading-relaxed text-mist">{say('Expert adds trial map layers, coordinates and how the numbers were worked out.', 'বিশেষজ্ঞ বাছলে পরীক্ষামূলক স্তর, স্থানাঙ্ক ও হিসাবের পদ্ধতিও দেখা যাবে।')}</p>
        </div>
        <div>
          <h3 className="text-sm font-bold text-foam">{say('Size of the letters', 'লেখার আকার')}</h3>
          <Choice
            label={say('Size of the letters', 'লেখার আকার')}
            className="mt-2.5"
            value={String(textSize)}
            onChange={(size) => setTextSize(Number(size))}
            options={TEXT_SIZES.map((size, i) => ({
              value: String(size),
              label: [say('Normal', 'সাধারণ'), say('Large', 'বড়'), say('Largest', 'সবচেয়ে বড়')][i],
            }))}
          />
        </div>
      </div>

      <div className="mt-5 border-t border-hair pt-5">
        <h3 className="mb-2.5 text-sm font-bold text-foam">{say('How fresh is the data?', 'তথ্য কতটা নতুন?')}</h3>
        <DataStatus />
      </div>
      {user && (
        <p className="mt-5 text-xs text-haze">
          {say('Logged in as', 'লগইন করা আছে')}: <span className="font-semibold text-mist">{user.name}</span>
        </p>
      )}
    </Sheet>
  );
}
