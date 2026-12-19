// Browser-only: sends a file to a Supabase Storage signed upload URL with XMLHttpRequest so the
// picker can show real progress (fetch has no upload progress events). Same request body as
// supabase-js `uploadToSignedUrl`: multipart with `cacheControl` and the file. The token in the
// URL authorises the upload; Supabase Storage answers CORS for any origin, nothing to configure.

export class DirectUploadError extends Error {
  constructor(
    public readonly status: number,
    public readonly aborted = false,
  ) {
    super(aborted ? "upload-aborted" : `upload-failed-${status}`);
    this.name = "DirectUploadError";
  }
}

/** Upload timeout: 10 MB on a slow 3G link (~0.5 Mbit/s) takes under 3 minutes. */
const TIMEOUT_MS = 5 * 60 * 1000;

export function putToSignedUrl(
  signedUrl: string,
  file: File,
  { onProgress, signal }: { onProgress?: (fraction: number) => void; signal?: AbortSignal } = {},
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DirectUploadError(0, true));
      return;
    }
    const xhr = new XMLHttpRequest();
    const onAbort = () => xhr.abort();
    signal?.addEventListener("abort", onAbort, { once: true });
    const done = () => signal?.removeEventListener("abort", onAbort);

    xhr.open("PUT", signedUrl);
    xhr.timeout = TIMEOUT_MS;
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) onProgress?.(Math.min(1, event.loaded / event.total));
    };
    xhr.onload = () => {
      done();
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(1);
        resolve();
      } else {
        reject(new DirectUploadError(xhr.status));
      }
    };
    xhr.onerror = () => {
      done();
      reject(new DirectUploadError(0));
    };
    xhr.ontimeout = xhr.onerror;
    xhr.onabort = () => {
      done();
      reject(new DirectUploadError(0, true));
    };

    const body = new FormData();
    body.append("cacheControl", "3600");
    body.append("", file);
    xhr.send(body);
  });
}
