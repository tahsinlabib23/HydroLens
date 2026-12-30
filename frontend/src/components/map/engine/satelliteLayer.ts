import L from 'leaflet';
import { SATELLITE_LEVELS, SATELLITE_TILE, satelliteTile } from '../satelliteFile';

/** Outside this box the file has nothing. */
const COUNTRY = L.latLngBounds([20.3, 87.9], [26.8, 93.2]);
/** The picture fades out around the country, but in the east the file ends in the hills: the same soft edge is made there. */
const EAST = { from: 92.72, to: 93.12 } as const;

/**
 * Our own satellite picture as a Leaflet layer. A stored tile has 512 pixels: ordinary screens show it that size (one
 * level below Leaflet's count), sharp screens at half the size. Where the best level is missing, the best one there is
 * is enlarged, so the picture has no holes.
 */
export class SatelliteLayer extends L.GridLayer {
  constructor(options: L.GridLayerOptions = {}) {
    const sharp = (window.devicePixelRatio || 1) >= 1.5;
    super({
      ...options,
      tileSize: sharp ? SATELLITE_TILE / 2 : SATELLITE_TILE,
      maxNativeZoom: SATELLITE_LEVELS.places + (sharp ? 0 : 1),
      maxZoom: 22,
      noWrap: true,
      bounds: COUNTRY,
      keepBuffer: 2,
      updateWhenZooming: false,
      updateInterval: 120,
    });
  }

  createTile(coords: L.Coords, done: L.DoneCallback) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SATELLITE_TILE;
    const level = coords.z - (this.getTileSize().x === SATELLITE_TILE ? 1 : 0);
    const stop = new AbortController();
    (canvas as any).stop = stop;
    void this.paint(canvas, level, coords.x, coords.y, stop.signal).then(
      () => done(undefined, canvas),
      (error) => {
        if (!stop.signal.aborted) done(error, canvas);
      },
    );
    return canvas;
  }

  private async paint(canvas: HTMLCanvasElement, z: number, x: number, y: number, signal: AbortSignal) {
    for (let up = 0; z - up >= 4; up++) {
      const blob = await satelliteTile(z - up, x >> up, y >> up, signal);
      if (!blob) {
        if (z - up <= SATELLITE_LEVELS.country) return; // outside the country
        continue;
      }
      const picture = await createImageBitmap(blob);
      if (!signal.aborted) {
        const part = SATELLITE_TILE / 2 ** up;
        const ctx = canvas.getContext('2d')!;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(picture, (x % 2 ** up) * part, (y % 2 ** up) * part, part, part, 0, 0, SATELLITE_TILE, SATELLITE_TILE);
        const across = (lng: number) => (((lng + 180) / 360) * 2 ** z - x) * SATELLITE_TILE;
        if (across(EAST.from) < SATELLITE_TILE) {
          const fade = ctx.createLinearGradient(across(EAST.from), 0, across(EAST.to), 0);
          fade.addColorStop(0, 'transparent');
          fade.addColorStop(1, '#000');
          ctx.globalCompositeOperation = 'destination-out';
          ctx.fillStyle = fade;
          ctx.fillRect(0, 0, SATELLITE_TILE, SATELLITE_TILE);
        }
      }
      picture.close();
      return;
    }
  }

  /** Leaflet takes a tile away: stop reading it and give its memory back at once. */
  _removeTile(key: string) {
    const tile = (this as any)._tiles[key]?.el;
    (L.GridLayer.prototype as any)._removeTile.call(this, key);
    if (tile) {
      tile.stop?.abort();
      tile.width = tile.height = 0;
    }
  }
}
