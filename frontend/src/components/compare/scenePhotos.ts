import { api } from '../../api/client';
import { warpColours } from './paint.ts';
import { sentinel2Tile, utmBox, utmZoneOf, type Bounds, type UtmGrid } from './projection.ts';
import { canvasOf, type Pair, type PlacedPicture } from './rasterPictures';
import { planWarp } from './warp.ts';

export interface Scene {
  id?: string;
  collection?: string;
  datetime?: string;
  platform?: string;
}

const RADAR = 'sentinel-1-rtc';
export const isRadar = (scene?: Scene | null) => scene?.collection === RADAR;

/** Whether we know where the corners of a scene's small preview lie. */
export const canPlace = (scene?: Scene | null) => Boolean(scene?.id && (isRadar(scene) || (scene.collection === 'sentinel-2-l2a' && sentinel2Tile(scene.id))));

/** Fetches the small preview of a scene and lays it where it belongs. */
async function photoOf(scene: Scene, regionId: string, place: Bounds, signal: AbortSignal): Promise<PlacedPicture> {
  const url = isRadar(scene) ? api.fileUrl.radarPreview(scene.id!, regionId) : api.fileUrl.scenePreview(scene.collection!, scene.id!);
  const answer = await fetch(url, { signal, credentials: 'same-origin' });
  if (!answer.ok) throw new Error(String(answer.status));
  const picture = await createImageBitmap(await answer.blob());
  const { width, height } = picture;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(picture, 0, 0);
  picture.close();
  const dots = ctx.getImageData(0, 0, width, height).data;
  canvas.width = canvas.height = 0;

  let grid: UtmGrid;
  if (isRadar(scene)) {
    // the server cuts this one to the place, in the UTM zone of its middle (canalwatchai/sar_fusion.py)
    const zone = utmZoneOf((place[0] + place[2]) / 2);
    const [left, bottom, right, top] = utmBox(place, zone);
    grid = { zone, left, top, width, height, dx: (right - left) / width, dy: (top - bottom) / height };
  } else {
    const { zone, left, top, metres } = sentinel2Tile(scene.id!)!;
    grid = { zone, left, top, width, height, dx: metres / width, dy: metres / height };
  }
  const warp = planWarp(grid);
  return { canvas: canvasOf(warpColours(dots, grid, warp), warp.width, warp.height), bounds: warp.bounds, outline: warp.outline, metres: grid.dx };
}

/**
 * The two small previews. One of them may be missing; when both are, the first error is thrown.
 * `lost`: one that should be there did not arrive, so asking again can help.
 */
export async function loadPhotos(before: Scene, after: Scene, regionId: string, place: Bounds, signal: AbortSignal): Promise<{ pair: Pair; lost: boolean }> {
  const one = (scene: Scene) => (canPlace(scene) ? photoOf(scene, regionId, place, signal) : Promise.reject(new Error('cannot be placed')));
  const [a, b] = await Promise.allSettled([one(before), one(after)]);
  signal.throwIfAborted();
  if (a.status === 'rejected' && b.status === 'rejected') throw a.reason;
  const lost = (a.status === 'rejected' && canPlace(before)) || (b.status === 'rejected' && canPlace(after));
  return { pair: { before: a.status === 'fulfilled' ? a.value : null, after: b.status === 'fulfilled' ? b.value : null }, lost };
}
