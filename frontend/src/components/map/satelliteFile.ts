import { PMTiles } from 'pmtiles';

/**
 * The satellite background: one file that ships with the app, so no outside map service is asked.
 * Sentinel-2 images of 9 to 17 February 2026 (dry season), made by frontend/tools/build_satellite_base.py.
 * The whole country down to level 10, the watched places down to level 13. A stored tile is 512 pixels wide.
 */
const FILE = '/assets/satellite/bangladesh-s2-2026.pmtiles';
export const SATELLITE_CREDIT = 'Contains modified Copernicus Sentinel data 2026';
export const SATELLITE_TILE = 512;
export const SATELLITE_LEVELS = { country: 10, places: 13 } as const;

let file: PMTiles | null = null;
let found: Promise<boolean> | null = null;

/** A picture of 2 x 2 pixels, to learn whether this browser can show AVIF pictures (all current ones can). */
const SAMPLE =
  'AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZk1BMUIAAADrbWV0YQAAAAAAAAAhaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAAAAAAAOcGl0bQAAAAAAAQAAAB5pbG9jAAAAAEQAAAEAAQAAAAEAAAETAAAAIQAAAChpaW5mAAAAAAABAAAAGmluZmUCAAAAAAEAAGF2MDFDb2xvcgAAAABqaXBycAAAAEtpcGNvAAAAFGlzcGUAAAAAAAAAAgAAAAIAAAAQcGl4aQAAAAADCAgIAAAADGF2MUOBAAwAAAAAE2NvbHJuY2x4AAEADQAGgAAAABdpcG1hAAAAAAAAAAEAAQQBAoMEAAAAKW1kYXQSAAoIGAA2yAhoNCAyExxHh4XdwAAsAAAAkDWOPH6O23U=';
const canShow = () => {
  const bytes = Uint8Array.from(atob(SAMPLE), (letter) => letter.charCodeAt(0));
  return createImageBitmap(new Blob([bytes], { type: 'image/avif' })).then((picture) => picture.close());
};

/** Whether this installation has the file and this browser can show its pictures. Asked once, and again after a failure. */
export function satelliteAvailable(): Promise<boolean> {
  file ??= new PMTiles(FILE);
  found ??= Promise.all([file.getHeader(), canShow()]).then(
    () => true,
    () => {
      // the reader remembers a failed answer too: after a break in the connection both have to start afresh
      file = null;
      found = null;
      return false;
    },
  );
  return found;
}

/**
 * The newest tiles stay at hand, about 30 kB each: the map, the flow of the rivers and the small pictures ask for the
 * same ones, and Chrome on Windows does not keep parts of a file.
 */
const MOST_KEPT = 96;
const kept = new Map<string, Blob>();

/** One picture tile, or null where there is none (outside Bangladesh, or no such detail there). */
export async function satelliteTile(z: number, x: number, y: number, signal?: AbortSignal): Promise<Blob | null> {
  if (!(await satelliteAvailable()) || !file) return null;
  const name = `${z}/${x}/${y}`;
  let blob = kept.get(name);
  if (!blob) {
    const tile = await file.getZxy(z, x, y, signal);
    if (!tile) return null;
    blob = new Blob([tile.data], { type: 'image/avif' });
  }
  kept.delete(name); // to the end of the list: the one that was not used for longest goes first
  kept.set(name, blob);
  if (kept.size > MOST_KEPT) kept.delete(kept.keys().next().value!);
  return blob;
}

const column = (lon: number, z: number) => ((lon + 180) / 360) * 2 ** z;
const row = (lat: number, z: number) => {
  const r = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z;
};

/**
 * Draws the satellite picture around a point so that it covers the whole canvas, `metres` wide.
 * Where a tile of the best level is missing, the coarser country picture shows instead.
 */
export async function drawSatellite(canvas: HTMLCanvasElement, centre: [lat: number, lon: number], metres: number, signal?: AbortSignal): Promise<boolean> {
  const ctx = canvas.getContext('2d');
  if (!ctx || !canvas.width || !(await satelliteAvailable())) return false;
  const [lat, lon] = centre;
  const world = 40_075_016.686 * Math.cos((lat * Math.PI) / 180);
  const best = Math.log2((world * canvas.width) / (metres * SATELLITE_TILE));
  const levels = [Math.min(SATELLITE_LEVELS.country, Math.max(4, Math.floor(best)))];
  const sharp = Math.min(SATELLITE_LEVELS.places, Math.ceil(best - 0.35));
  if (sharp > levels[0]) levels.push(sharp);
  let drawn = false;
  for (const z of levels) {
    const size = (canvas.width * world) / metres / 2 ** z; // one tile on the canvas
    const left = column(lon, z) - canvas.width / 2 / size;
    const top = row(lat, z) - canvas.height / 2 / size;
    const jobs: Array<Promise<void>> = [];
    for (let x = Math.floor(left); x < left + canvas.width / size; x++) {
      for (let y = Math.floor(top); y < top + canvas.height / size; y++) {
        jobs.push(
          satelliteTile(z, x, y, signal)
            .then((blob) => (blob ? createImageBitmap(blob) : null))
            .then((picture) => {
              if (!picture || signal?.aborted) return;
              // half a pixel more on each side, so no hairline shows between tiles
              ctx.drawImage(picture, (x - left) * size - 0.5, (y - top) * size - 0.5, size + 1, size + 1);
              picture.close();
              drawn = true;
            }),
        );
      }
    }
    await Promise.all(jobs);
    if (signal?.aborted) return false;
  }
  return drawn;
}
