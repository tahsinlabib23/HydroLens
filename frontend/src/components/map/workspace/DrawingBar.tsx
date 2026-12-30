import type { RefObject } from 'react';
import { Check, Crosshair, Undo2, X } from 'lucide-react';
import { say } from '../../../i18n/localise';
import type { MapDrawMode } from '../../../state/useMapDrawing';
import { useWorkspace } from '../../../state/Workspace';
import type { BangladeshMapHandle } from '../BangladeshMap';

const LEAST_CORNERS = 3;

const taskOf = (mode: MapDrawMode): { title: string; how: string } => {
  switch (mode) {
    case 'bank-transect':
      return {
        title: say('Mark a line across the riverbank', 'নদীর পাড়ের ওপর দিয়ে একটি রেখা দিন'),
        how: say('Press in the water first, then well inside the land behind the bank.', 'প্রথমে পানিতে চাপ দিন, তারপর পাড় পেরিয়ে ডাঙার বেশ ভেতরে।'),
      };
    case 'osm-scenario':
      return { title: say('Mark where a canal is blocked', 'খাল কোথায় বন্ধ, তা চিহ্নিত করুন'), how: say('Press on the canal line at the blocked spot.', 'খালের রেখায় বন্ধ জায়গাটিতে চাপ দিন।') };
    case 'microzone':
      return { title: say('Draw a watch zone', 'নজরদারির এলাকা আঁকুন'), how: say('Press each corner of the zone, one after another. Three corners or more.', 'এলাকার কোণগুলোতে একে একে চাপ দিন। অন্তত তিনটি কোণ লাগবে।') };
    case 'report-point':
      return { title: say('Mark the place of your report', 'রিপোর্টের জায়গা চিহ্নিত করুন'), how: say('Press the map where you saw it.', 'মানচিত্রে যেখানে দেখেছেন সেখানে চাপ দিন।') };
    default:
      return { title: say('Which river or canal?', 'কোন নদী বা খাল?'), how: say('Press any river, canal or pond on the map to check it with satellite pictures.', 'স্যাটেলাইট ছবিতে দেখতে মানচিত্রে যেকোনো নদী, খাল বা পুকুরে চাপ দিন।') };
  }
};

/** What to press on the map, and how to do it without a mouse: the map itself draws the cross in its middle. `shift`: room taken at the left. */
export function DrawingBar({ map, shift }: { map: RefObject<BangladeshMapHandle>; shift: number }) {
  const { drawMode, drawings, undoPoint, cancelDrawing, finishDrawing, scanTarget, scanRunning } = useWorkspace();
  if (drawMode === 'none' || (drawMode === 'scan-anywhere' && scanRunning && scanTarget)) return null; // then its card says all
  const { title, how } = taskOf(drawMode);
  const points = drawMode === 'microzone' ? drawings.microzone.length : drawMode === 'bank-transect' ? drawings.transect.coords.length : 0;
  const zone = drawMode === 'microzone';
  const scan = drawMode === 'scan-anywhere';
  return (
      <div
        role="group"
        aria-label={title}
        className="glass sheet-in absolute left-1/2 z-20 flex w-[min(720px,calc(100vw-24px))] -translate-x-1/2 flex-wrap items-center gap-x-5 gap-y-2.5 rounded-[20px] !bg-[rgba(6,20,23,0.88)] px-5 py-3 shadow-dock"
        style={{ bottom: 'calc(var(--dock) + 4px)', marginLeft: shift }}
      >
        <div role="status" className="min-w-[200px] flex-1">
          <p className="text-[15px] font-bold leading-snug text-foam">
            {scan && scanTarget ? say('Another spot?', 'অন্য জায়গা?') : title}
            {points > 0 && (
              <span className="ml-2.5 text-xs font-semibold text-place-text">
                {zone ? say(`${points} ${points === 1 ? 'corner' : 'corners'} so far`, `এ পর্যন্ত ${points}টি কোণ`) : say(`${points} of 2 points`, `২টির মধ্যে ${points}টি বিন্দু`)}
              </span>
            )}
          </p>
          <p className="mt-0.5 text-[13px] leading-snug text-mist">{how}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => map.current?.pickCentre()} className={`btn btn-sm !min-h-[40px] ${zone && points >= LEAST_CORNERS ? 'btn-quiet' : 'btn-light'}`}>
            <Crosshair className="h-4 w-4" aria-hidden="true" />
            {say('Use the middle of the map', 'মানচিত্রের মাঝখান নিন')}
          </button>
          {points > 0 && (
            <button type="button" onClick={undoPoint} className="btn btn-sm btn-quiet !min-h-[40px]">
              <Undo2 className="h-4 w-4" aria-hidden="true" />
              {say('Undo', 'একটি বাদ দিন')}
            </button>
          )}
          {zone && (
            <button type="button" disabled={points < LEAST_CORNERS} onClick={finishDrawing} className="btn btn-sm btn-primary !min-h-[40px]">
              <Check className="h-4 w-4" aria-hidden="true" />
              {say('Done', 'হয়ে গেছে')}
            </button>
          )}
          <button type="button" onClick={cancelDrawing} className="btn btn-sm btn-quiet !min-h-[40px]">
            <X className="h-4 w-4" aria-hidden="true" />
            {say('Cancel', 'বাতিল')}
          </button>
        </div>
      </div>
  );
}
