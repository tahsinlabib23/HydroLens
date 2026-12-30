import { useEffect, useRef, useState, type RefObject } from 'react';
import type { FeatureCollection } from 'geojson';
import { useReducedMotion } from '../../hooks/useMedia';
import type { Thing } from '../map/engine/sheets.ts';
import { ChangeLayer } from './ChangeLayer';
import { PictureMap, type PictureMapEvents } from './PictureMap';
import type { Bounds } from './projection.ts';
import type { Pictures } from './usePictures';

interface Wanted {
  /** what is on the map belongs to this check, or to the bare place */
  key: string;
  /** false while the frame of the map is not drawn yet */
  framed: boolean;
  place: Bounds | null;
  pictures: Pictures;
  changes: FeatureCollection | null;
  marks: boolean;
  picked: string | null;
  /** no check here: the background is all there is to see */
  bare: boolean;
  share: number;
  /** pixels at the upper and lower edge that are covered by controls */
  clearAbove: number;
  clearBelow: number;
  /** panels standing on the picture, in pixels of the map window; joined to one text to see whether they moved */
  covered: string;
  label: string;
  lang: string;
  events: PictureMapEvents;
}

/** Keeps the Leaflet map in step with what the screen says. Returns the map and the changes from large to small. */
export function usePictureMap(box: RefObject<HTMLDivElement>, wanted: Wanted): { map: RefObject<PictureMap>; things: Thing[]; reset: () => void } {
  const { key, place, pictures, changes, marks, picked, bare, share, clearAbove, clearBelow, covered, label, lang } = wanted;
  const map = useRef<PictureMap | null>(null);
  const events = useRef(wanted.events);
  events.current = wanted.events;
  const still = useReducedMotion();
  const [things, setThings] = useState<Thing[]>([]);
  const ready = Boolean(place) && wanted.framed;
  const seen = useRef<string | null>(null);

  useEffect(() => {
    if (!box.current || !place) return;
    const made = new PictureMap(box.current, [(place[1] + place[3]) / 2, (place[0] + place[2]) / 2], label, {
      onPick: (...e) => events.current.onPick(...e),
      onUnder: (...e) => events.current.onUnder(...e),
    });
    map.current = made;
    seen.current = null;
    const watcher = new ResizeObserver(() => made.resize());
    watcher.observe(box.current);
    return () => {
      watcher.disconnect();
      made.remove();
      map.current = null;
    };
    // one map for the life of the screen; the effects below bring it up to date
  }, [ready]);

  useEffect(() => map.current?.setStill(still), [still, ready]);
  useEffect(() => map.current?.describe(label), [label, ready]);
  useEffect(() => map.current?.setBare(bare), [bare, ready]);
  useEffect(() => map.current?.setShare(share), [share, ready]);
  useEffect(() => map.current?.setPictures(pictures.pair), [pictures.pair, ready]);
  useEffect(() => {
    if (!map.current) return;
    map.current.setChanges(changes); // also when the language changes: the areas are written on the map
    setThings(map.current.changes());
  }, [changes, lang, ready]);
  useEffect(() => map.current?.setChangesShown(marks), [marks, ready]);
  useEffect(() => map.current?.setClear(clearAbove, clearBelow, covered ? covered.split(';').map((r) => r.split(',').map(Number)) : []), [clearAbove, clearBelow, covered, ready]);
  useEffect(() => map.current?.setPicked(picked), [picked, ready]);

  // the small photos are looked at from farther away than the sharp pictures
  const far = pictures.kind === 'photo' && pictures.shown === 'photo';
  const metres = far ? (pictures.pair?.before ?? pictures.pair?.after)?.metres ?? null : null;
  const look = (glide: boolean) => {
    if (!place || !map.current) return;
    if (far) map.current.showAround(place, metres && metres > 50 ? metres : 107, glide);
    else map.current.showPlace(place, glide);
  };
  const where = place?.join() ?? '';
  useEffect(() => {
    look(seen.current === key);
    if (map.current) seen.current = key;
  }, [key, where, far, ready]);

  return { map, things, reset: () => look(true) };
}

export const spotOf = ChangeLayer.spotOf;
