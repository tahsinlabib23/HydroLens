import { useState, type RefObject } from 'react';
import { ImageDown, Maximize2, Minus, Plus, ScanSearch } from 'lucide-react';
import { say } from '../../../i18n/localise';
import { useWorkspace } from '../../../state/Workspace';
import type { BangladeshMapHandle } from '../BangladeshMap';

/** Zoom, back to the place, the whole country, and the map as a picture. Phones zoom with two fingers. */
export function MapButtons({ map, phone }: { map: RefObject<BangladeshMapHandle>; phone: boolean }) {
  const { mapViewMode, setMapViewMode, viewPlace } = useWorkspace();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  const country = () => {
    viewPlace(null);
    if (mapViewMode === 'bangladesh') map.current?.showCountry();
    else setMapViewMode('bangladesh');
  };
  const place = () => (mapViewMode === 'pilot' ? map.current?.showPlace() : setMapViewMode('pilot'));
  const save = async () => {
    setSaving(true);
    setFailed(false);
    try {
      await map.current?.exportPNG();
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };

  const buttons = [
    ...(phone
      ? []
      : [
          { name: say('Zoom in', 'কাছে আনুন'), icon: Plus, press: () => map.current?.zoomBy(1) },
          { name: say('Zoom out', 'দূরে নিন'), icon: Minus, press: () => map.current?.zoomBy(-1) },
        ]),
    { name: say('Back to the open place', 'খোলা এলাকায় ফিরুন'), icon: ScanSearch, press: place },
    { name: say('Show the whole country', 'সারা দেশ দেখান'), icon: Maximize2, press: country },
    { name: say('Save the map as a picture (PNG)', 'মানচিত্রটি ছবি হিসেবে রাখুন (PNG)'), icon: ImageDown, press: () => void save(), wait: saving },
  ];
  return (
    <div>
      <div className={`glass flex overflow-hidden rounded-[14px] ${phone ? 'w-11 flex-col divide-y divide-white/10' : 'divide-x divide-white/10'}`}>
        {buttons.map(({ name, icon: Icon, press, wait }) => (
          <button
            key={name}
            type="button"
            onClick={press}
            disabled={wait}
            aria-label={name}
            title={name}
            className={`grid place-items-center text-foam/85 transition duration-300 ease-river -outline-offset-2 hover:bg-white/10 hover:text-foam disabled:opacity-40 ${phone ? 'h-11 w-11' : 'h-10 flex-1'}`}
          >
            <Icon className="h-[17px] w-[17px]" aria-hidden="true" />
          </button>
        ))}
      </div>
      {failed && (
        <p role="alert" className="glass mt-2 rounded-xl px-3 py-2 text-xs text-foam">
          {say('The picture could not be made. Try again.', 'ছবিটি তৈরি করা যায়নি। আবার চেষ্টা করুন।')}
        </p>
      )}
    </div>
  );
}
