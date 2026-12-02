import { ChevronLeft, ChevronRight, Compass, X } from 'lucide-react';

export interface TourStep {
  title: string;
  body: string;
  actionLabel?: string;
}

export const TOUR_STEPS: TourStep[] = [
  {
    title: '1 / 5 · National Bangladesh River & Canal Atlas',
    body: 'Self-rendered HTML5 Canvas vector map showing all 544 ADM3 upazilas, 6,787 clipped HydroRIVERS reaches, and 5 active CharLife & CanalWatch monitoring pilots — zero external tile servers required.',
  },
  {
    title: '2 / 5 · Sariakandi (Jamuna) — CharLife River & Bank Change',
    body: 'Coral polygons highlight Water→Land (exposed sandbars / chars) while cyan polygons highlight Land→Water (new channel / bank cutting). Numbered #1–#3 badges pin the largest hotspots directly on the map.',
  },
  {
    title: '3 / 5 · Chaktai Khal (Chattogram) — Urban Canal Encroachment & U-Net ML',
    body: 'CanalWatch monitors urban drainage khals alongside OSM waterways. Click "Run PyTorch U-Net ML" to run live 12-channel deep learning inference trained on ESA WorldCover 10 m.',
  },
  {
    title: '4 / 5 · Before/After Swipe Comparator & 24-Month Spectral History',
    body: 'Inspect paired Sentinel-2/Landsat quicklooks with the draggable swipe slider, review hectare/decimal/katha metrics, and explore interactive 24-month MNDWI/NDVI/NDBI charts.',
  },
  {
    title: '5 / 5 · Bangla Field Advisories, SMS Drafts & Evidence Reports',
    body: 'Log community field reports with GPS, draw operator Char-Grid microzones, preview Bangla/English SMS alerts, and export printable Executive Briefs or PDF/GeoJSON review bundles.',
  },
];

interface GuidedTourOverlayProps {
  stepIndex: number | null;
  onStepChange: (next: number) => void;
  onClose: () => void;
}

export function GuidedTourOverlay({ stepIndex, onStepChange, onClose }: GuidedTourOverlayProps) {
  if (stepIndex === null) return null;
  const step = TOUR_STEPS[stepIndex];
  if (!step) return null;

  return (
    <div className="fixed bottom-5 right-5 z-50 w-[340px] sm:w-[400px] bg-slate-900 text-white rounded-2xl shadow-2xl border border-slate-700/80 p-4 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 text-emerald-400 text-xs font-bold">
          <Compass className="w-4 h-4" />
          <span>LIVE SHOWCASE TOUR</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="w-6 h-6 rounded-md hover:bg-slate-800 grid place-items-center text-slate-400 hover:text-white"
          aria-label="Close guided tour"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div>
        <h4 className="text-sm font-extrabold text-white">{step.title}</h4>
        <p className="text-xs text-slate-300 leading-relaxed mt-1">{step.body}</p>
      </div>

      <div className="flex items-center justify-between pt-2 border-t border-slate-800">
        <div className="flex gap-1">
          {TOUR_STEPS.map((_, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => onStepChange(idx)}
              className={`h-1.5 rounded-full transition-all ${
                idx === stepIndex ? 'w-6 bg-emerald-400' : 'w-2 bg-slate-600 hover:bg-slate-500'
              }`}
              aria-label={`Go to step ${idx + 1}`}
            />
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={stepIndex === 0}
            onClick={() => onStepChange(stepIndex - 1)}
            className="h-7 px-2 rounded-lg bg-slate-800 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-40 inline-flex items-center gap-1"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            Prev
          </button>
          {stepIndex < TOUR_STEPS.length - 1 ? (
            <button
              type="button"
              onClick={() => onStepChange(stepIndex + 1)}
              className="h-7 px-3 rounded-lg bg-emerald-500 text-slate-950 text-xs font-extrabold hover:bg-emerald-400 inline-flex items-center gap-1"
            >
              Next
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="h-7 px-3 rounded-lg bg-emerald-500 text-slate-950 text-xs font-extrabold hover:bg-emerald-400"
            >
              Finish
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
