// HEIC/HEIF photos (iPhone camera default). Safari decodes them itself; other browsers cannot, so
// when decoding fails for a HEIC file it is converted to JPEG in the browser first. The converter
// (`heic-to`, libheif in a Web Worker, ~3 MB) is loaded only then, never in the main bundle.

import { isHeifHeader } from "@/lib/files/sniff";

import { renameForType } from "./presets";

/** Turns a HEIC blob into a JPEG blob. */
export type HeicConverter = (blob: Blob) => Promise<Blob>;
export type HeicConverterLoader = () => Promise<HeicConverter>;

/** JPEG quality of the converted copy; the normal preset re-encodes it again afterwards. */
const CONVERT_QUALITY = 0.92;

/** Raised when a HEIC file could not be converted (the member gets the "send a screenshot" text). */
export class HeicConversionError extends Error {
  constructor(cause?: unknown) {
    super("heic-conversion-failed", { cause });
    this.name = "HeicConversionError";
  }
}

const heicMimePattern = /^image\/hei[cf](-sequence)?$/i;
const heicNamePattern = /\.(heic|heif)$/i;

/** HEIC by its first bytes when given, else by MIME type or file name (Android often sends no type). */
export function looksLikeHeic(file: { name?: string; type?: string }, head?: Uint8Array | null) {
  if (head && head.length >= 12) return isHeifHeader(head);
  return heicMimePattern.test(file.type ?? "") || heicNamePattern.test(file.name ?? "");
}

/** First `length` bytes of a file (empty when it cannot be read). */
export async function readHead(file: Blob, length = 16) {
  try {
    return new Uint8Array(await file.slice(0, length).arrayBuffer());
  } catch {
    return new Uint8Array();
  }
}

export async function isHeicFile(file: Blob & { name?: string }) {
  const head = await readHead(file);
  return looksLikeHeic(file, head.length >= 12 ? head : null);
}

/** Loads `heic-to` on demand (dynamic import → its own chunk); the build without eval, which the script policy does not allow. */
export const loadHeicConverter: HeicConverterLoader = async () => {
  const { heicTo } = await import("heic-to/csp");
  return (blob) => heicTo({ blob, quality: CONVERT_QUALITY, type: "image/jpeg" });
};

/** Converts a HEIC file to a JPEG `File` ("IMG_1234.HEIC" → "IMG_1234.jpg"). */
export async function convertHeicToJpeg(file: File, loadConverter: HeicConverterLoader = loadHeicConverter): Promise<File> {
  try {
    const convert = await loadConverter();
    const blob = await convert(file);
    if (!(blob instanceof Blob) || !blob.size) throw new Error("empty result");
    return new File([blob], renameForType(file.name, "image/jpeg"), { lastModified: Date.now(), type: "image/jpeg" });
  } catch (error) {
    throw new HeicConversionError(error);
  }
}

/**
 * Decodes `file` with `decode`; when that fails and the file is HEIC, converts it to JPEG and
 * decodes the copy. Returns the decoded value and the file that was decoded (the JPEG copy after a
 * conversion), so previews and the encoder use something every browser can read.
 * Non-HEIC failures are re-thrown unchanged; a failed conversion throws `HeicConversionError`.
 */
export async function decodeWithHeicFallback<T>(
  file: File,
  decode: (file: File) => Promise<T>,
  { loadConverter = loadHeicConverter, onConvert }: { loadConverter?: HeicConverterLoader; onConvert?: () => void } = {},
): Promise<{ decoded: T; file: File }> {
  try {
    return { decoded: await decode(file), file };
  } catch (error) {
    if (!(await isHeicFile(file))) throw error;
    onConvert?.();
    const converted = await convertHeicToJpeg(file, loadConverter);
    try {
      return { decoded: await decode(converted), file: converted };
    } catch (decodeError) {
      throw new HeicConversionError(decodeError);
    }
  }
}
