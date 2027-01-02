import { fitInside, QUALITY } from '../../../utils/photo.ts';

const SERVER_LIMIT = 8 * 1024 * 1024;
const SERVER_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export type PhotoTrouble = 'not-a-picture' | 'too-large';

/**
 * Checks that the file is a picture this browser can open, and makes a smaller copy before it is sent. The copy does not
 * carry the hidden details of the original (place, time, phone).
 * A phone photo of 8 MB becomes less than 1 MB, which matters on a slow connection by the river.
 */
export async function preparePhoto(file: File): Promise<File | PhotoTrouble> {
  const picture = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => null);
  if (!picture) return 'not-a-picture';
  try {
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = fitInside(picture.width, picture.height);
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#fff'; // a see-through PNG would turn black
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(picture, 0, 0, canvas.width, canvas.height);
    }
    const smaller = ctx && (await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', QUALITY)));
    canvas.width = 0; // gives the memory back at once; phones have little
    if (smaller && smaller.size <= SERVER_LIMIT) return new File([smaller], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
    return file.size <= SERVER_LIMIT && SERVER_TYPES.includes(file.type) ? file : 'too-large';
  } finally {
    picture.close();
  }
}
