import { api } from '../../api/client';
import { sentinel2Tile, toMercator, utmBox, utmZoneOf, type Bounds, type UtmGrid } from '../compare/projection.ts';
import type { PlacedPicture } from '../compare/rasterPictures';
import { matrixFor, viewOf, type View } from './placeView.ts';
import { RADAR } from './scenes.ts';

export interface SceneRef {
  id?: string;
  collection?: string;
  datetime?: string;
  platform?: string;
}

/** Few at a time: the server fetches each picture from the public archive, which takes about ten seconds. */
const AT_ONCE = 3;
let busy = 0;
const queue: Array<() => void> = [];
async function turn(signal: AbortSignal): Promise<() => void> {
  if (busy >= AT_ONCE)
    await new Promise<void>((go) => {
      const leave = () => {
        const i = queue.indexOf(next);
        if (i >= 0) queue.splice(i, 1);
        go();
      };
      const next = () => {
        signal.removeEventListener('abort', leave);
        go();
      };
      signal.addEventListener('abort', leave, { once: true });
      queue.push(next);
    });
  signal.throwIfAborted();
  busy += 1;
  return () => {
    busy -= 1;
    queue.shift()?.();
  };
}

/** The last few files stay for a while: a print and its film frame are cut from the same one. */
const FILES_KEPT = 12;
const files = new Map<string, Promise<Blob>>();

/** Asks for each file once. Waiting for a turn can be given up; a request that has begun is finished, for whoever wants it next. */
async function fileOf(url: string, signal: AbortSignal): Promise<Blob> {
  if (!files.has(url)) {
    const done = await turn(signal);
    if (files.has(url)) done();
    else {
      const loading = fetch(url, { credentials: 'same-origin' })
        .then((answer) => {
          if (!answer.ok) throw new Error(String(answer.status));
          return answer.blob();
        })
        .finally(done);
      files.set(url, loading);
      loading.catch(() => files.delete(url)); // may be asked for again
      if (files.size > FILES_KEPT) files.delete(files.keys().next().value!);
    }
  }
  const file = await files.get(url)!;
  signal.throwIfAborted();
  return file;
}

export const isRadar = (scene?: SceneRef | null) => scene?.collection === RADAR;

/** Whether the archive has a small picture of the scene whose place on the map we know. */
export const hasPicture = (scene?: SceneRef | null): boolean => Boolean(scene?.id && (isRadar(scene) || sentinel2Tile(scene.id)));

/** Where the dots of the small picture lie. */
function gridOf(scene: SceneRef, place: Bounds, width: number, height: number): UtmGrid | null {
  if (isRadar(scene)) {
    // the server cuts this one to the place, in the UTM zone of its middle (canalwatchai/sar_fusion.py)
    const zone = utmZoneOf((place[0] + place[2]) / 2);
    const [left, bottom, right, top] = utmBox(place, zone);
    return { zone, left, top, width, height, dx: (right - left) / width, dy: (top - bottom) / height };
  }
  const tile = sentinel2Tile(scene.id!);
  return tile && { zone: tile.zone, left: tile.left, top: tile.top, width, height, dx: tile.metres / width, dy: tile.metres / height };
}

/** Fetches the small picture of a scene and draws the part that the view shows. */
export async function drawScene(canvas: HTMLCanvasElement, scene: SceneRef, regionId: string, place: Bounds, view: View, signal: AbortSignal): Promise<void> {
  const url = isRadar(scene) ? api.fileUrl.radarPreview(scene.id!, regionId) : api.fileUrl.scenePreview(scene.collection!, scene.id!);
  const picture = await createImageBitmap(await fileOf(url, signal));
  const grid = gridOf(scene, place, picture.width, picture.height);
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (grid) {
    ctx.imageSmoothingQuality = 'high';
    ctx.setTransform(...matrixFor(grid, view, canvas.width, canvas.height, [(place[0] + place[2]) / 2, (place[1] + place[3]) / 2]));
    ctx.drawImage(picture, 0, 0);
    ctx.resetTransform();
  }
  picture.close();
}

/** Draws a picture whose corners are known in longitude and latitude. */
export function drawPlaced(canvas: HTMLCanvasElement, picture: PlacedPicture, view: View) {
  const [w, s] = toMercator(picture.bounds[0], picture.bounds[1]);
  const [e, n] = toMercator(picture.bounds[2], picture.bounds[3]);
  const x = canvas.width / (view.east - view.west);
  const y = canvas.height / (view.north - view.south);
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(picture.canvas, (w - view.west) * x, (view.north - n) * y, (e - w) * x, (n - s) * y);
}

export interface Frame {
  canvas: HTMLCanvasElement;
  /** share of the place that the picture really shows, in percent: a satellite's path can end inside a place */
  covered: number;
}
export const FRAME = { width: 312, height: 240 };
const MOST_KEPT = 160;
const frames = new Map<string, Promise<Frame>>();

/** The place in one scene, as a small frame for the film strip. Frames stay, so that going back and forth costs nothing. */
export function sceneFrame(scene: SceneRef, regionId: string, place: Bounds, signal: AbortSignal): Promise<Frame> {
  const key = `${regionId}/${scene.id}`;
  const known = frames.get(key);
  if (known) return known;
  const making = (async () => {
    const canvas = document.createElement('canvas');
    canvas.width = FRAME.width;
    canvas.height = FRAME.height;
    await drawScene(canvas, scene, regionId, place, viewOf(place, FRAME.width / FRAME.height), signal);
    return { canvas, covered: coveredShare(canvas, place) };
  })();
  frames.set(key, making);
  if (frames.size > MOST_KEPT) frames.delete(frames.keys().next().value!);
  making.catch(() => frames.delete(key)); // may be asked for again
  return making;
}

function coveredShare(canvas: HTMLCanvasElement, place: Bounds): number {
  const view = viewOf(place, canvas.width / canvas.height);
  const x = canvas.width / (view.east - view.west);
  const y = canvas.height / (view.north - view.south);
  const [w, s] = toMercator(place[0], place[1]);
  const [e, n] = toMercator(place[2], place[3]);
  // two dots inside the edge, where the drawing fades out
  const box = [(w - view.west) * x + 2, (view.north - n) * y + 2, (e - w) * x - 4, (n - s) * y - 4].map(Math.round) as [number, number, number, number];
  const dots = canvas.getContext('2d')!.getImageData(...box).data;
  let seen = 0;
  for (let i = 0; i < dots.length; i += 4) if (dots[i + 3] > 40 && dots[i] + dots[i + 1] + dots[i + 2] > 0) seen += 1;
  return Math.round((seen / (dots.length / 4)) * 100);
}
