import type { ReactNode } from 'react';
import { say } from '../../i18n/localise';
import { useWorkspace } from '../../state/Workspace';
import { checkLegend, markOf } from '../map/layerCatalog';
import { LegendMark } from '../map/workspace/LegendMark';
import { kindName, LOSS_AND_GAIN } from '../map/workspace/spotLook';
import { Sheet } from '../ui/Sheet';
import { ChangeDrawing, DividerDrawing, NearbyDrawing } from './guide/drawings';
import { PlacesPicture } from './guide/PlacesPicture';

/** How to read the map: three steps, the before/after screen, and what the pictures cannot tell. */
export function HowToGuide() {
  const { closeDialog, setGuideSeen, setTourStep, goTo } = useWorkspace();
  const close = () => {
    setGuideSeen(true);
    closeDialog();
  };
  const leave = (act: () => void) => () => {
    close();
    act();
  };
  return (
    <Sheet
      reading
      size="wide"
      title={say('How to read the map', 'মানচিত্র যেভাবে পড়বেন')}
      intro={say('Three steps. You need no account and no training.', 'তিনটি ধাপ। অ্যাকাউন্ট বা প্রশিক্ষণ লাগে না।')}
      onClose={close}
      footer={
        <div className="flex flex-wrap gap-2.5">
          <button type="button" onClick={leave(() => goTo('map'))} className="btn btn-primary max-[420px]:flex-1">
            {say('Go to the map', 'মানচিত্রে যান')}
          </button>
          <button type="button" onClick={leave(() => setTourStep(0))} className="btn btn-quiet max-[420px]:flex-1">
            {say('Take the tour', 'ঘুরে দেখুন')}
          </button>
        </div>
      }
    >
      <ol>
        <li className="grid items-center gap-x-9 gap-y-4 pb-9 pt-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
          <Step title={say('1. Choose a place', '১. একটি এলাকা বাছুন')}>
            <p>{say('Amber dots are places HydroLens watches. Press one, or pick its name from the row at the top.', 'কমলা বিন্দুগুলো হাইড্রোলেন্সের নজরদারির এলাকা। একটিতে চাপ দিন, অথবা উপরের সারি থেকে নাম বাছুন।')}</p>
            <p className="mt-2">{say('To look at any other river, canal or pond, press “Check any spot” and then the spot on the map.', 'অন্য যেকোনো নদী, খাল বা পুকুর দেখতে “যেকোনো জায়গা দেখুন” চেপে মানচিত্রে সেই জায়গায় চাপ দিন।')}</p>
          </Step>
          <PlacesPicture />
        </li>

        <li className="border-t border-hair py-9">
          <Step title={say('2. Read the colours', '২. রং বুঝুন')}>
            <p className="max-w-prose">{say('Two satellite pictures of the same place are compared. Only two kinds of change are marked.', 'একই জায়গার দুটি স্যাটেলাইট ছবি তুলনা করা হয়। শুধু দুই রকম বদল চিহ্নিত হয়।')}</p>
          </Step>
          <div className="mt-5 grid gap-x-9 gap-y-7 md:grid-cols-2">
            {(['loss', 'gain'] as const).map((kind) => (
              <Change key={kind} kind={kind} />
            ))}
          </div>
        </li>

        <li className="grid gap-x-9 gap-y-9 border-t border-hair py-9 md:grid-cols-2">
          <div className={SIDE_BY_SIDE}>
            <NearbyDrawing />
            <Step title={say('3. See who is affected', '৩. কারা ক্ষতিগ্রস্ত দেখুন')}>
              <p>{say('The panel of a place counts the homes and schools near the marks, if this server has that map. Press a mark to read about that one spot.', 'এলাকার প্যানেলে চিহ্নের কাছের বাড়ি ও স্কুল গোনা হয়, যদি এই সার্ভারে সেই মানচিত্র থাকে। একটি চিহ্নে চাপ দিলে শুধু সেই জায়গার কথা পড়তে পারবেন।')}</p>
            </Step>
          </div>
          <div className={SIDE_BY_SIDE}>
            <DividerDrawing />
            <Step title={say('Then compare the pictures', 'তারপর ছবি মিলিয়ে দেখুন')}>
              <p>{say('On “Before / After”, drag the white line. Left of it is the earlier picture, right of it the later one. The arrow keys move it too.', '“আগে / পরে” পাতায় সাদা দাগটি টানুন। বাঁয়ে আগের ছবি, ডানে পরের ছবি। তীর চিহ্নের বোতামেও সরে।')}</p>
            </Step>
          </div>
        </li>
      </ol>

      <div className="grid gap-x-9 gap-y-7 border-t border-hair pt-7 sm:grid-cols-2">
        <section aria-labelledby="guide-marks">
          <h3 id="guide-marks" className="text-sm font-bold text-foam">
            {say('Other marks on the map', 'মানচিত্রের অন্য চিহ্ন')}
          </h3>
          <ul className="mt-3 space-y-2 text-sm text-mist">
            {[
              { ...markOf('places'), label: say('A place HydroLens watches', 'হাইড্রোলেন্সের নজরদারির এলাকা') },
              { ...markOf('field-reports'), label: say('Somebody sent a report from here', 'এখান থেকে কেউ রিপোর্ট পাঠিয়েছেন') },
              ...checkLegend(),
              { ...markOf('ml-prob'), label: say('What the AI would mark, a second opinion', 'এআই যা চিহ্নিত করত, দ্বিতীয় মত') },
            ].map((row) => (
              <li key={row.label} className="flex items-start gap-3">
                <span className="mt-0.5">
                  <LegendMark colour={row.colour} mark={row.mark} />
                </span>
                {row.label}
              </li>
            ))}
          </ul>
        </section>
        <section aria-labelledby="guide-limits" className="text-sm leading-relaxed">
          <h3 id="guide-limits" className="font-bold text-foam">
            {say('These are early warnings', 'এগুলো প্রাথমিক সতর্কতা')}
          </h3>
          <p className="mt-3 text-place-text">{say('Please check on the ground before you act.', 'ব্যবস্থা নেওয়ার আগে মাঠে যাচাই করুন।')}</p>
          <p className="mt-2 text-mist">
            {say(
              'A satellite sees that water and land differ between two days. It does not see why: the season, plants on the water or cloud can look like a change. Things narrower than about 10 metres can be missed.',
              'স্যাটেলাইট দেখে দুই দিনে পানি ও মাটি আলাদা। কেন, তা দেখে না: ঋতু, পানির উপরের গাছপালা বা মেঘও বদলের মতো দেখাতে পারে। প্রায় ১০ মিটারের চেয়ে সরু কিছু ধরা না-ও পড়তে পারে।',
            )}
          </p>
        </section>
      </div>
    </Sheet>
  );
}

/** A small drawing with its text beside it. */
const SIDE_BY_SIDE = 'grid grid-cols-[118px_minmax(0,1fr)] items-start gap-x-4 min-[480px]:grid-cols-[170px_minmax(0,1fr)] min-[480px]:gap-x-5';

function Step({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <div>
      <h3 className="text-lg font-extrabold tracking-[-0.01em] text-foam">{title}</h3>
      <div className="mt-2 text-[15px] leading-relaxed text-mist">{children}</div>
    </div>
  );
}

/** One kind of change as it happens: the earlier picture, the later one, and the mark on the map. */
function Change({ kind }: { kind: 'loss' | 'gain' }) {
  const moments = [
    ['before', say('Before', 'আগে')],
    ['after', say('After', 'পরে')],
    ['map', say('On the map', 'মানচিত্রে')],
  ] as const;
  return (
    <div>
      <div className="grid grid-cols-3 gap-2">
        {moments.map(([moment, name]) => (
          <figure key={moment}>
            <ChangeDrawing kind={kind} moment={moment} />
            <figcaption className="mt-1.5 text-2xs text-haze">{name}</figcaption>
          </figure>
        ))}
      </div>
      <p className="mt-2.5 flex items-center gap-2.5 text-[15px] font-bold text-foam">
        <LegendMark {...LOSS_AND_GAIN[kind]} wide />
        {kind === 'loss' ? say('Red lines', 'লাল দাগ') : say('Blue waves', 'নীল ঢেউ')}: {kindName(kind)}
      </p>
      <p className="mt-1 text-sm leading-relaxed text-mist">
        {kind === 'loss'
          ? say('A new sandbar or char, or a canal or pond that was filled.', 'নতুন বালুচর বা চর, অথবা ভরাট হওয়া খাল বা পুকুর।')
          : say('A bank or char that was washed away, or flooding.', 'ভেঙে যাওয়া তীর বা চর, অথবা জলাবদ্ধতা।')}
      </p>
    </div>
  );
}
