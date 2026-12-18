// A failed attachment leaves a valid report. Retry only the attachment.
export async function saveObservation(
  pendingId: string | null,
  create: () => Promise<{ id: string }>,
  photo: File | null,
  upload: (id: string, photo: File) => Promise<unknown>,
): Promise<string | null> {
  const id = pendingId ?? (await create()).id;
  if (photo) {
    try {
      await upload(id, photo);
    } catch {
      return id;
    }
  }
  return null;
}
