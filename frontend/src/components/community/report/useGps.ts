import { useEffect, useRef, useState } from 'react';
import { say } from '../../../i18n/localise';

export interface GpsFix {
  lat: number;
  lng: number;
  accuracyM: number;
}

const WAIT_MS = 20_000;

const TROUBLE = {
  absent: () => say('This browser cannot give your location here. Press the spot on the map instead.', 'এই ব্রাউজার এখানে আপনার অবস্থান দিতে পারে না। মানচিত্রে জায়গাটিতে চাপ দিন।'),
  denied: () =>
    say('The browser may not use your location. Allow it in the browser settings, or press the spot on the map.', 'ব্রাউজারের আপনার অবস্থান জানার অনুমতি নেই। ব্রাউজারের সেটিংসে অনুমতি দিন, অথবা মানচিত্রে জায়গাটিতে চাপ দিন।'),
  unknown: () =>
    say('The phone could not find where you are. Go into the open and try again, or press the spot on the map.', 'ফোন আপনার অবস্থান খুঁজে পায়নি। খোলা জায়গায় গিয়ে আবার চেষ্টা করুন, অথবা মানচিত্রে জায়গাটিতে চাপ দিন।'),
};

/** Asks the phone once where it is. */
export function useGps(onFix: (fix: GpsFix) => void) {
  const [looking, setLooking] = useState(false);
  const [trouble, setTrouble] = useState<keyof typeof TROUBLE | null>(null);
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);

  const ask = () => {
    if (looking) return;
    if (!navigator.geolocation || !window.isSecureContext) {
      setTrouble('absent');
      return;
    }
    setTrouble(null);
    setLooking(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        // kept even when the window was closed meanwhile: the reporter asked for it
        onFix({ lat: coords.latitude, lng: coords.longitude, accuracyM: Math.max(1, Math.round(coords.accuracy)) });
        if (here.current) setLooking(false);
      },
      (error) => {
        if (!here.current) return;
        setLooking(false);
        setTrouble(error.code === error.PERMISSION_DENIED ? 'denied' : 'unknown');
      },
      { enableHighAccuracy: true, timeout: WAIT_MS, maximumAge: 30_000 },
    );
  };
  return { ask, looking, trouble: trouble && TROUBLE[trouble](), clearTrouble: () => setTrouble(null) };
}
