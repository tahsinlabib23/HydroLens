/** The white line between the two pictures. Its place is the share of the width that shows the earlier picture, 0 to 100. */
export const clampShare = (share: number) => Math.max(0, Math.min(100, share));

/** Where the line goes when it is dragged: `grab` is how far beside the line the finger took hold of it. */
export const shareAt = (pointerX: number, grab: number, left: number, width: number) =>
  width > 0 ? clampShare(((pointerX - grab - left) / width) * 100) : 50;

const OPENING = { least: 30, most: 75 };

/** Where the line stands when a comparison opens: in the middle, or where both dates show enough, when cloud or the edge of a picture empties one half. */
export const openingShare = (even: number | null) =>
  even === null ? 50 : Math.max(OPENING.least, Math.min(OPENING.most, even));

const STEP = 2;
const LEAP = 10;

/** The new place after a key press, or null when the key means nothing here. */
export function shareAfterKey(share: number, key: string, shift: boolean): number | null {
  const by = shift ? LEAP : STEP;
  switch (key) {
    case 'ArrowLeft':
    case 'ArrowDown':
      return clampShare(share - by);
    case 'ArrowRight':
    case 'ArrowUp':
      return clampShare(share + by);
    case 'PageDown':
      return clampShare(share - LEAP);
    case 'PageUp':
      return clampShare(share + LEAP);
    case 'Home':
      return 0;
    case 'End':
      return 100;
    default:
      return null;
  }
}

/** June to October, Bangladesh time: rivers stand high and wetlands are full. */
export function inMonsoon(date: string | null | undefined): boolean | null {
  const time = date ? new Date(date).getTime() : NaN;
  if (!Number.isFinite(time)) return null;
  const month = new Date(time + 6 * 3_600_000).getUTCMonth();
  return month >= 5 && month <= 9;
}
