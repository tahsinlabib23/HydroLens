// A failed attachment leaves a valid report. Retry only the attachment.
export async function saveObservation(
  pendingId: string | null,
  create: () => Promise<{ id: string }>,
  photo: File | null,
  upload: (id: string, photo: File) => Promise<unknown>,
  onPhotoError?: (reason: string) => void,
  offline: (err: unknown) => boolean = () => false,
): Promise<string | null> {
  const id = pendingId ?? (await create()).id;
  if (photo) {
    try {
      await upload(id, photo);
    } catch (err: any) {
      if (offline(err)) throw err; // not refused: the caller keeps the whole report and sends it later
      onPhotoError?.(String(err?.message || ''));
      return id;
    }
  }
  return null;
}
