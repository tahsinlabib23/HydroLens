import { bnNumbers, say } from '../../../i18n/localise.ts';
import type { LegendRow } from '../mapTypes';
import { FONT } from './names.ts';
import { weave } from './patterns.ts';

/** What stands around the saved map picture. */
interface PictureWords {
  file: string;
  title: string;
  subtitle: string;
  legend: LegendRow[];
}

const PAPER = '#071a1d';

function mark(ctx: CanvasRenderingContext2D, row: LegendRow, x: number, y: number) {
  ctx.save();
  ctx.translate(x, y - 7);
  ctx.strokeStyle = row.colour;
  ctx.fillStyle = row.colour;
  ctx.beginPath();
  if (row.mark === 'line' || row.mark === 'broken-line') {
    ctx.moveTo(1, 10);
    ctx.bezierCurveTo(8, 1, 14, 14, 23, 4);
    ctx.lineWidth = 2.6;
    if (row.mark === 'broken-line') ctx.setLineDash([5, 4]);
    else ctx.lineCap = 'round';
  } else if (row.mark === 'dot' || row.mark === 'ring') {
    ctx.arc(12, 7, 5, 0, Math.PI * 2);
    ctx.globalAlpha = row.mark === 'dot' ? 1 : 0.2;
    ctx.fill();
    ctx.globalAlpha = 1;
    if (row.mark === 'dot') ctx.strokeStyle = '#f4f8f7';
    ctx.lineWidth = 1.8;
  } else if (row.mark === 'pin') {
    ctx.arc(12, 5.5, 4.5, Math.PI, 0);
    ctx.quadraticCurveTo(16, 9, 12, 14);
    ctx.quadraticCurveTo(8, 9, 7.5, 5.5);
    ctx.fill();
  }
  if (['line', 'broken-line', 'dot', 'ring', 'pin'].includes(row.mark)) {
    if (row.mark !== 'pin') ctx.stroke();
    ctx.restore();
    return;
  }
  ctx.roundRect(0, 0, 24, 14, 3);
  if (row.mark === 'stripes' || row.mark === 'hatch' || row.mark === 'waves' || row.mark === 'fill') {
    ctx.save();
    ctx.clip();
    ctx.globalAlpha = 0.3;
    ctx.fillStyle = row.colour;
    ctx.fillRect(0, 0, 24, 14);
    ctx.globalAlpha = 1;
    if (row.mark !== 'fill') {
      ctx.fillStyle = weave(ctx, row.mark, row.colour, 2, 0, 0);
      ctx.fillRect(0, 0, 24, 14);
    }
    ctx.restore();
  }
  ctx.lineWidth = 1.5;
  if (row.mark === 'dashed') ctx.setLineDash([4, 3]);
  ctx.stroke();
  ctx.restore();
}

/** Saves the map as it is on screen, with everything a reader needs who was not there: what, where, when, from whom. */
export async function savePicture(map: any, words: PictureWords): Promise<void> {
  const { width, height } = map;
  const scale = Math.max(2, map.dpr || 1);
  const phone = width < 620;
  const pad = phone ? 16 : 24;
  const sheet = document.createElement('canvas');
  const ctx = sheet.getContext('2d')!;

  // the legend goes into as many columns as fit
  ctx.font = `500 13px ${FONT}`;
  const wide = Math.max(120, ...words.legend.map((row) => ctx.measureText(row.label).width + 34 + 24));
  const columns = Math.max(1, Math.min(words.legend.length, Math.floor((width - pad * 2) / wide)));
  const rows = Math.ceil(words.legend.length / columns);
  const lines = (text: string, font: string, room: number) => {
    ctx.font = font;
    const out: string[] = [];
    let line = '';
    for (const word of text.split(' ')) {
      if (line && ctx.measureText(`${line} ${word}`).width > room) {
        out.push(line);
        line = word;
      } else line = line ? `${line} ${word}` : word;
    }
    return line ? [...out, line] : out;
  };
  const titles = lines(words.title, `800 ${phone ? 20 : 26}px ${FONT}`, width - pad * 2);
  const subtitles = lines(words.subtitle, `500 14px ${FONT}`, width - pad * 2);
  const caution = say('Signs from satellite pictures, to be checked on the ground. Not proof.', 'স্যাটেলাইট ছবির চিহ্ন, মাঠে যাচাই করতে হবে। এটি প্রমাণ নয়।');
  const small = lines(`${caution} ${map.attrEl.textContent || ''}`, `500 11.5px ${FONT}`, width - pad * 2);
  const head = pad + titles.length * (phone ? 27 : 34) + subtitles.length * 21 + 14;
  const foot = 16 + rows * 24 + 8 + small.length * 17 + pad - 4;

  sheet.width = Math.round(width * scale);
  sheet.height = Math.round((head + height + foot) * scale);
  ctx.scale(scale, scale);
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, width, head + height + foot);

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, head, width, height);
  ctx.clip();
  ctx.fillStyle = '#04100f';
  ctx.fillRect(0, head, width, height);
  const box = map.container.getBoundingClientRect();
  for (const tile of map.groundPictures?.() || []) {
    const r = tile.getBoundingClientRect();
    if (!r.width || !tile.width) continue;
    ctx.globalAlpha = Number(getComputedStyle(tile).opacity) || 1;
    ctx.drawImage(tile, r.left - box.left, head + r.top - box.top, r.width, r.height);
  }
  ctx.globalAlpha = 1;
  for (const canvas of [map.groundCanvas, map.flowCanvas, map.canvas]) ctx.drawImage(canvas, 0, head, width, height);
  // the scale, at the lower left of the map
  const bar = parseFloat(map.scaleBarEl.style.width) || 80;
  ctx.fillStyle = 'rgba(4, 16, 15, 0.72)';
  ctx.beginPath();
  ctx.roundRect(pad - 10, head + height - 44, bar + 74, 32, 9);
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(pad, head + height - 31);
  ctx.lineTo(pad, head + height - 25);
  ctx.lineTo(pad + bar, head + height - 25);
  ctx.lineTo(pad + bar, head + height - 31);
  ctx.stroke();
  ctx.font = `600 12px ${FONT}`;
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'middle';
  ctx.fillText(map.scaleTextEl.textContent || '', pad + bar + 9, head + height - 28);
  ctx.restore();

  ctx.textBaseline = 'alphabetic';
  let y = pad + (phone ? 18 : 22);
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 ${phone ? 20 : 26}px ${FONT}`;
  for (const line of titles) {
    ctx.fillText(line, pad, y);
    y += phone ? 27 : 34;
  }
  ctx.fillStyle = '#b9cdc9';
  ctx.font = `500 14px ${FONT}`;
  for (const line of subtitles) {
    ctx.fillText(line, pad, y);
    y += 21;
  }

  y = head + height + 28;
  words.legend.forEach((row, i) => {
    const x = pad + (i % columns) * ((width - pad * 2) / columns);
    const top = y + Math.floor(i / columns) * 24;
    mark(ctx, row, x, top - 4);
    ctx.fillStyle = '#e4efec';
    ctx.font = `500 13px ${FONT}`;
    ctx.textBaseline = 'middle';
    ctx.fillText(row.label, x + 34, top - 4);
  });
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#8fa8a4';
  ctx.font = `500 11.5px ${FONT}`;
  small.forEach((line, i) => ctx.fillText(line, pad, head + height + 16 + rows * 24 + 18 + i * 17));
  const where = bnNumbers(say('Made with HydroLens', 'HydroLens দিয়ে তৈরি'));
  ctx.font = `700 12px ${FONT}`;
  if (!phone) {
    ctx.fillStyle = '#7fd6d8';
    ctx.textAlign = 'right';
    ctx.fillText(where, width - pad, pad + 18);
  }

  const blob = await new Promise<Blob | null>((resolve) => sheet.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error(say('The picture could not be made.', 'ছবিটি তৈরি করা যায়নি।'));
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.download = words.file;
  link.href = url;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
