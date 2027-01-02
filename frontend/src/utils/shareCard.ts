// Draws the picture card for WhatsApp and Facebook in the browser. Nothing is uploaded.
import type { AnswerTone, PlaceAnswer } from './placeAnswer';

const W = 1080;
const H = 1350;
const PAD = 72;
const FONT = "'Noto Sans Bengali', 'Plus Jakarta Sans Variable', sans-serif";

export const TONE_COLOR: Record<AnswerTone, { band: string; on: string }> = {
  danger: { band: '#b91c1c', on: '#ffffff' },
  warn: { band: '#c2410c', on: '#ffffff' },
  watch: { band: '#fde047', on: '#1c1917' },
  ok: { band: '#047857', on: '#ffffff' },
  unknown: { band: '#475569', on: '#ffffff' },
};

function sign(ctx: CanvasRenderingContext2D, tone: AnswerTone, x: number, y: number, size: number, color: string) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 24, size / 24);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const path = tone === 'ok' ? 'M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20M8 12l3 3l5-6'
    : tone === 'unknown' ? 'M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01'
      : 'M21.7 18L13.7 4a2 2 0 0 0-3.4 0L2.3 18a2 2 0 0 0 1.7 3h16a2 2 0 0 0 1.7-3M12 9v4M12 17h.01';
  ctx.stroke(new Path2D(path));
  ctx.restore();
}

export function wrapLines(text: string, maxWidth: number, width: (s: string) => number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (line && width(next) > maxWidth) {
      out.push(line);
      line = word;
    } else line = next;
  }
  if (line) out.push(line);
  return out;
}

export async function drawShareCard(place: string, district: string, answer: PlaceAnswer, lang: 'en' | 'bn', date: string): Promise<Blob> {
  // the Bangla letters come in a separate font file: wait for it, or the card would use another font
  const sample = `${place} ${answer.title} ${answer.lines.join(' ')} Hydro`;
  await Promise.all([400, 600, 700].map((w) => document.fonts.load(`${w} 40px 'Noto Sans Bengali'`, sample))).catch(() => undefined);
  await document.fonts.load("700 40px 'Plus Jakarta Sans Variable'", sample).catch(() => undefined);

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const tone = TONE_COLOR[answer.tone];
  const lead = lang === 'bn' ? 1.5 : 1.35; // Bangla letters reach higher and lower
  const bn = lang === 'bn';

  // Long texts get smaller letters until everything fits.
  for (let scale = 1.25; ; scale -= 0.05) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);
    ctx.textBaseline = 'top';
    const block = (text: string, x: number, y: number, max: number, px: number, weight: number, color: string) => {
      const size = Math.round(px * scale);
      ctx.font = `${weight} ${size}px ${FONT}`;
      ctx.fillStyle = color;
      for (const line of wrapLines(text, max, (s) => ctx.measureText(s).width)) {
        ctx.fillText(line, x, y + size * (lead - 1) / 2);
        y += size * lead;
      }
      return y;
    };

    // coloured band: measure first, then draw on top of it
    const textX = PAD + 150;
    const textW = W - textX - PAD;
    let y = block(place, textX, 64, textW, 56, 700, '#ffffff');
    if (district) y = block(district, textX, y, textW, 34, 400, '#ffffff');
    y = block(answer.title, textX, y + 20, textW, 62, 700, '#ffffff');
    const band = Math.max(y + 50, 300);
    ctx.fillStyle = tone.band;
    ctx.fillRect(0, 0, W, band);
    y = block(place, textX, 64, textW, 56, 700, tone.on);
    if (district) y = block(district, textX, y, textW, 34, 400, tone.on);
    block(answer.title, textX, y + 20, textW, 62, 700, tone.on);
    sign(ctx, answer.tone, PAD - 8, band / 2 - 62, 124, tone.on);

    y = band + 54;
    for (const line of answer.lines) y = block(line, PAD, y, W - 2 * PAD, 42, 600, '#14211c') + 28;

    const boxTop = y + 8;
    y = block(bn ? 'কী করবেন' : 'What to do', PAD + 36, boxTop + 28, W - 2 * PAD - 72, 38, 700, '#0a4a3c');
    y = block(answer.todo, PAD + 36, y + 4, W - 2 * PAD - 72, 40, 400, '#14211c') + 28;
    ctx.strokeStyle = '#0e5f4d';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(PAD, boxTop, W - 2 * PAD, y - boxTop, 24);
    ctx.stroke();

    const foot = bn ? `স্যাটেলাইটের প্রাথমিক সতর্কতা, সরকারি সতর্কবার্তা নয়। কার্ড তৈরি: ${date}` : `Early warning from satellites, not an official warning. Card made: ${date}`;
    const footY = y + 36;
    const end = block(foot, PAD, footY, W - 2 * PAD, 30, 400, '#334155');
    if (end > H - 110 && scale > 0.55) continue;
    ctx.font = `700 38px ${FONT}`;
    ctx.fillStyle = '#0e5f4d';
    ctx.fillText('HydroLens', PAD, H - 84);
    break;
  }
  return new Promise((done, fail) => canvas.toBlob((b) => (b ? done(b) : fail(new Error('no picture'))), 'image/png'));
}
