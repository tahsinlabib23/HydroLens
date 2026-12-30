/** The server keeps at most this many pixels on the long side; sending more only costs the reporter data. */
const LONGEST_SIDE = 2400;
const LARGE_FILE = 2 * 1024 * 1024;
const SERVER_LIMIT = 8 * 1024 * 1024;
const SERVER_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export type PhotoTrouble = 'not-a-picture' | 'too-large';

/**
 * Checks that the file is a picture this browser can open, and makes a large one smaller before it is sent.
 * A phone photo of 8 MB becomes less than 1 MB, which matters on a slow connection by the river.
 */
export async function preparePhoto(file: File): Promise<File | PhotoTrouble> {
  const picture = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => null);
  if (!picture) return 'not-a-picture';
  try {
    const fits = Math.max(picture.width, picture.height) <= LONGEST_SIDE;
    if (fits && file.size <= LARGE_FILE && SERVER_TYPES.includes(file.type)) return file;
    const scale = Math.min(1, LONGEST_SIDE / Math.max(picture.width, picture.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(picture.width * scale);
    canvas.height = Math.round(picture.height * scale);
    canvas.getContext('2d')?.drawImage(picture, 0, 0, canvas.width, canvas.height);
    const smaller = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.86));
    canvas.width = 0; // gives the memory back at once; phones have little
    if (smaller && smaller.size <= SERVER_LIMIT) return new File([smaller], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
    return file.size <= SERVER_LIMIT && SERVER_TYPES.includes(file.type) ? file : 'too-large';
  } finally {
    picture.close();
  }
}
