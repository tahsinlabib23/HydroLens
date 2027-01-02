/** Phone photos are 6 to 14 MB. Officials need to see the place, not every leaf: a smaller copy gets through a weak signal. */
export const MAX_SIDE = 1600;
const QUALITY = 0.82;

export function fitInside(width: number, height: number, max = MAX_SIDE): [number, number] {
  const scale = Math.min(1, max / Math.max(width, height));
  return [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
}

/** The same picture as a smaller JPEG without its hidden details (place, time, phone). The original if this browser cannot do it. */
export async function smallerPhoto(photo: File): Promise<File> {
  try {
    const picture = await createImageBitmap(photo, { imageOrientation: 'from-image' });
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = fitInside(picture.width, picture.height);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff'; // a see-through PNG would turn black
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(picture, 0, 0, canvas.width, canvas.height);
    picture.close();
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', QUALITY));
    if (!blob || blob.size >= photo.size) return photo;
    return new File([blob], photo.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
  } catch {
    return photo;
  }
}
