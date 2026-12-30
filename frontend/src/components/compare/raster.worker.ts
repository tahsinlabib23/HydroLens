import { evenLine, paintRadar, paintWater } from './paint.ts';
import type { FromWorker, PaintedSide, ToWorker } from './rasterPictures';
import { NotReadable, readBands, readDirectory } from './tiff.ts';
import { planWarp } from './warp.ts';

const reply = (message: FromWorker, give: Transferable[] = []) => (self as unknown as Worker).postMessage(message, give);

/** The whole file, telling how much has arrived. */
async function download(url: string): Promise<ArrayBuffer> {
  const answer = await fetch(url, { credentials: 'same-origin' });
  if (!answer.ok || !answer.body) throw Object.assign(new Error('no file'), { status: answer.status });
  const total = Number(answer.headers.get('Content-Length')) || 0;
  let file = new Uint8Array(total || 32 * 1024 * 1024);
  let have = 0;
  let told = 0;
  const reader = answer.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (have + value.length > file.length) {
      const larger = new Uint8Array(Math.max(file.length * 2, have + value.length));
      larger.set(file.subarray(0, have));
      file = larger;
    }
    file.set(value, have);
    have += value.length;
    if (have - told > 400_000 || have === total) {
      told = have;
      reply({ step: 'loading', bytes: have, total });
    }
  }
  return file.buffer.slice(0, have);
}

self.onmessage = async (event: MessageEvent<ToWorker>) => {
  try {
    const file = await download(event.data.url);
    reply({ step: 'painting' });
    const info = readDirectory(file);
    const wanted = ['before', 'after'].flatMap((side) => [`${side}_mndwi`, `${side}_subpixel_water_fraction`, `${side}_vv_db`, `${side}_vh_db`]);
    const bands = await readBands(file, info, wanted);
    const warp = planWarp(info);
    const side = (kind: 'water' | 'radar', name: 'before' | 'after'): PaintedSide | null => {
      if (kind === 'water') {
        const index = bands[`${name}_mndwi`];
        return index ? { dots: paintWater(index, bands[`${name}_subpixel_water_fraction`], info, info.nodata, warp) } : null;
      }
      const vv = bands[`${name}_vv_db`];
      const vh = bands[`${name}_vh_db`];
      return vv && vh ? { dots: paintRadar(vv, vh, info, info.nodata, warp) } : null;
    };
    const water = { before: side('water', 'before'), after: side('water', 'after') };
    const radar = { before: side('radar', 'before'), after: side('radar', 'after') };
    const main = water.before && water.after ? water : radar;
    const line = main.before && main.after ? evenLine(main.before.dots, main.after.dots, warp.width) : null;
    const give = [water.before, water.after, radar.before, radar.after].flatMap((s) => (s ? [s.dots.buffer] : []));
    reply({ step: 'done', width: warp.width, height: warp.height, bounds: warp.bounds, outline: warp.outline, metres: info.dx, line, water, radar }, give);
  } catch (error) {
    const status = (error as { status?: number }).status ?? 0;
    reply({ step: 'failed', status, unreadable: error instanceof NotReadable });
  }
};
