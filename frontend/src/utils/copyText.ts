/** Puts a text on the clipboard. False when the browser does not allow it (or the page has no https): show the text then. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
