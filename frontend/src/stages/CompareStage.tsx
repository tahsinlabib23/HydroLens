import { PlacePills } from '../components/shell/PlacePills';
import { CornerNote } from '../components/shell/CornerNote';
import { Cautions, ChangeNumbers, CheckChooser, CheckStrip } from '../components/compare/CheckStrip';
import { useShownCheck } from '../components/map/workspace/useShownCheck';
import { SatelliteSwipeComparator } from '../components/review/SatelliteSwipeComparator';
import { Problem, Waiting } from '../components/ui/Notes';
import { useLow, usePhone } from '../hooks/useMedia';
import { say } from '../i18n/localise';
import { useWorkspace } from '../state/Workspace';

/** Two satellite dates of the open place on one map, with a line to drag between them. */
export default function CompareStage() {
  const { stage, activeRegionId } = useWorkspace();
  const low = useLow();
  const phone = usePhone() && !low; // sideways it gets the wide layout, in one row above and one below
  const { check } = useShownCheck();
  const shown = check?.region_id === activeRegionId ? check : null;
  const landsat = [shown?.before, shown?.after].some((scene) => scene?.collection?.startsWith('landsat'));

  return (
    <div className="absolute inset-0 overflow-hidden">
      <SatelliteSwipeComparator
        layout="full"
        analysis={shown}
        regionId={activeRegionId}
        on={stage === 'compare'}
        footer={(open) => shown && (phone ? <PhoneStrip open={open} /> : low ? <LowStrip /> : <CheckStrip />)}
      >
        <div className="absolute inset-x-0 top-[calc(var(--bar)-7px)] z-20 [mask-image:linear-gradient(90deg,transparent,#000_14px,#000_calc(100%-14px),transparent)] min-[721px]:inset-x-5">
          <PlacePills className="mx-auto w-fit max-w-full px-3.5 py-0.5" />
        </div>
        {!shown && <NoCheck />}
      </SatelliteSwipeComparator>
      <CornerNote>
        {say('Contains modified Copernicus Sentinel data', 'পরিবর্তিত Copernicus Sentinel তথ্য আছে')}
        {landsat && say(', and Landsat data from the USGS', ', আর USGS-এর Landsat তথ্য')}
        {'. '}
        {say('Processed by the HydroLens server.', 'প্রক্রিয়া করেছে HydroLens সার্ভার।')}
      </CornerNote>
      <CornerNote side="right">
        <span className="block pr-[72px]">{say('Signs to check, not proof', 'যাচাইয়ের ইঙ্গিত, প্রমাণ নয়')}</span>
      </CornerNote>
    </div>
  );
}

/** `open`: the key is unfolded, so there is room for the whole warning. */
function PhoneStrip({ open }: { open: boolean }) {
  return (
    <>
      <ChangeNumbers small />
      <div className="mt-1.5 flex items-center justify-between gap-3">
        <Cautions short={!open} className="min-w-0" />
        <CheckChooser small />
      </div>
    </>
  );
}

/** One row for a phone held sideways; the dates stand in the upper corners. */
function LowStrip() {
  return (
    <div className="flex min-w-0 flex-1 items-center gap-4">
      <ChangeNumbers small />
      <Cautions short className="min-w-0 flex-1" />
      <CheckChooser small />
    </div>
  );
}

/** Why there is nothing to compare here: still loading, no check yet, or no answer. */
function NoCheck() {
  const { checksState, checksMessage, reloadChecks, detailState, analyses, activeRegion, placesState, placesMessage, reloadPlaces, goTo } = useWorkspace();
  const slab = 'absolute left-1/2 top-1/2 z-20 w-[min(430px,calc(100%-40px))] -translate-x-1/2 -translate-y-1/2';
  if (placesState === 'error')
    return (
      <div className={slab}>
        <Problem message={placesMessage || say('The list of places could not be read.', 'এলাকার তালিকা পড়া যায়নি।')} onRetry={reloadPlaces} />
      </div>
    );
  if (checksState === 'error' || (analyses.length > 0 && detailState === 'error'))
    return (
      <div className={slab}>
        <Problem message={checksMessage || say('The satellite check of this place could not be read.', 'এই এলাকার স্যাটেলাইট পর্যবেক্ষণ পড়া যায়নি।')} onRetry={reloadChecks} />
      </div>
    );
  if (analyses.length > 0 || checksState === 'loading' || checksState === 'idle')
    return (
      <div className={slab}>
        <Waiting className="mx-auto w-56">{say('Fetching the satellite check…', 'স্যাটেলাইট পর্যবেক্ষণ আনা হচ্ছে…')}</Waiting>
      </div>
    );
  return (
    <div className={`${slab} text-center [text-shadow:0_1px_14px_rgba(4,16,15,0.95)] before:absolute before:-inset-x-24 before:-inset-y-28 before:-z-10 before:bg-[radial-gradient(closest-side,rgba(4,16,15,0.82),transparent)] before:content-['']`}>
      <h2 className="text-[26px] font-extrabold leading-tight tracking-[-0.015em] text-foam">{say('Nothing to compare here yet', 'এখানে এখনো তুলনা করার কিছু নেই')}</h2>
      <p className="mt-3 text-[15px] leading-relaxed text-mist">
        {say(
          `${activeRegion?.label ?? 'This place'} has no satellite check so far. Choose two dates, and the server compares them. What you see behind this text is only our background picture.`,
          `${activeRegion?.label ?? 'এই এলাকা'}: এখনো কোনো স্যাটেলাইট পর্যবেক্ষণ হয়নি। দুটি তারিখ বেছে নিলে সার্ভার তুলনা করে দেবে। পেছনের ছবিটি শুধু মানচিত্রের পটভূমি।`,
        )}
      </p>
      <button type="button" className="btn btn-primary mt-5" onClick={() => goTo('review')}>
        {say('Choose two dates', 'দুটি তারিখ বেছে নিন')}
      </button>
    </div>
  );
}
