export { stripExtension } from '@myastrosky/core/photo-name-match';

/** Trigger a browser download of a Blob with the given filename. */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/** The downloads waiting to hear where they were saved, by file name, oldest first. */
const awaitingSave = new Map<string, ((path: string | null) => void)[]>();
let hearingSaves = false;

/**
 * Downloads a Blob as `filename`, and answers where it was saved: its path in the desktop app, which asks where to
 * save it (`null` when the user closed that dialog), and nothing in a browser, which does not say.
 */
export function saveBlob(blob: Blob, filename: string): Promise<string | null | undefined> {
  const api = window.electronAPI;
  if (!api?.onDownloadDone) {
    downloadBlob(blob, filename);
    return Promise.resolve(undefined);
  }
  if (!hearingSaves) {
    hearingSaves = true;
    api.onDownloadDone(({ name, path }) => {
      const waiting = awaitingSave.get(name);
      const answer = waiting?.shift();
      if (waiting && waiting.length === 0) awaitingSave.delete(name);
      answer?.(path);
    });
  }
  return new Promise((resolve) => {
    awaitingSave.set(filename, [...(awaitingSave.get(filename) ?? []), resolve]);
    downloadBlob(blob, filename);
  });
}

/** Lets the browser download `url` itself as `filename`, without the page holding the file. */
export function downloadFromUrl(url: string, filename: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

/** Resolve the pixel dimensions of an image File. Returns {width:0, height:0} if unreadable. */
export function getFileDimensions(file: File): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve({ width: 0, height: 0 });
    };
    img.src = url;
  });
}
