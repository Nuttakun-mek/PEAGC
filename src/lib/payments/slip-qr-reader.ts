import "server-only";

import jsQR from "jsqr";

import type { FileKind } from "../files/sniff";
import { type SlipQr, parseSlipQr } from "./slip-qr";

/**
 * Finds the QR on the picture of a slip. An unread QR is normal (cut off, blurred, a PDF) and is
 * never the payer's mistake: the result only says what was found, and this never throws.
 */
export type SlipQrRead = SlipQr | { kind: "not-found" } | { kind: "skipped"; reason: "error" | "pdf" };

/** Bigger pictures are not decoded at all (a phone's 50 MP photo still is). */
const MAX_PIXELS = 60_000_000;
/** The picture is decoded once at this size; the attempts below work on that copy. */
const BASE_EDGE = 1800;
/** No new attempt starts after this. One attempt takes well under half a second. */
const TIME_BUDGET_MS = 2500;

type Attempt = {
  edge: number;
  /** Part of the height to look at, from the top (0–1). */
  from?: number;
  inverted?: boolean;
  /** Stretch the contrast: pale prints and photos of a screen. */
  normalise?: boolean;
};

/** Cheap first. Banks print the QR near the bottom, so the lower half gets a closer look. */
const attempts: readonly Attempt[] = [
  { edge: 1000 },
  { edge: 1600 },
  { edge: 1600, from: 0.5 },
  { edge: 700 },
  { edge: 1400, from: 0.4, normalise: true },
  { edge: 1300, inverted: true, normalise: true },
];

/** Which finding to report when several attempts found different things. */
const rank: Record<SlipQrRead["kind"], number> = { "not-found": 0, other: 1, payment: 2, damaged: 3, skipped: 0, slip: 4 };

type Grey = { data: Buffer; height: number; width: number };

/** jsQR wants RGBA; the picture is grey, so the three colours are the same number. */
function toRgba({ data, height, width }: Grey) {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let from = 0, to = 0; to < rgba.length; from += 1, to += 4) {
    const value = data[from];
    rgba[to] = value;
    rgba[to + 1] = value;
    rgba[to + 2] = value;
    rgba[to + 3] = 255;
  }
  return rgba;
}

/** The text of the QR in the picture, or null. The decoder itself fails on some pictures: same as finding none. */
function decode(grey: Grey, inverted: boolean) {
  try {
    // "onlyInvert" is broken in jsQR 1.4 (it scans a picture it never made); "invertFirst" works.
    return jsQR(toRgba(grey), grey.width, grey.height, { inversionAttempts: inverted ? "invertFirst" : "dontInvert" })?.data ?? null;
  } catch {
    return null;
  }
}

export async function readSlipQr(file: { bytes: Uint8Array; kind: FileKind }, budgetMs = TIME_BUDGET_MS): Promise<SlipQrRead> {
  if (file.kind === "pdf") return { kind: "skipped", reason: "pdf" };
  const startedAt = Date.now();
  let best: SlipQrRead = { kind: "not-found" };

  try {
    // Loaded here, not at the top: a server that cannot load the picture library must still take slips.
    const { default: sharp } = await import("sharp");
    const { data, info } = await sharp(file.bytes, { failOn: "none", limitInputPixels: MAX_PIXELS })
      .rotate()
      .flatten({ background: "#ffffff" })
      .greyscale()
      .resize({ fit: "inside", height: BASE_EDGE, width: BASE_EDGE, withoutEnlargement: true })
      .raw()
      .timeout({ seconds: 5 })
      .toBuffer({ resolveWithObject: true });
    if (info.channels !== 1) return { kind: "skipped", reason: "error" };

    for (const attempt of attempts) {
      if (Date.now() - startedAt >= budgetMs) break;
      const top = Math.floor(info.height * (attempt.from ?? 0));
      let picture = sharp(data, { raw: { channels: 1, height: info.height, width: info.width } });
      if (top > 0) picture = picture.extract({ height: info.height - top, left: 0, top, width: info.width });
      if (attempt.normalise) picture = picture.normalise();
      const sized = await picture
        .resize({ fit: "inside", height: attempt.edge, width: attempt.edge })
        // Resizing works in colour; bring it back to one channel.
        .toColourspace("b-w")
        .raw()
        .toBuffer({ resolveWithObject: true });
      if (sized.info.channels !== 1) continue;

      const text = decode({ data: sized.data, height: sized.info.height, width: sized.info.width }, attempt.inverted ?? false);
      if (text === null) continue;
      const found = parseSlipQr(text);
      if (found.kind === "slip") return found;
      if (rank[found.kind] > rank[best.kind]) best = found;
    }
    return best;
  } catch (error) {
    // The message of a decoder names the problem ("bad seek"), never the content of the picture.
    console.warn("[payments] slip QR not read:", error instanceof Error ? error.message.slice(0, 120) : "unknown");
    return best.kind === "not-found" ? { kind: "skipped", reason: "error" } : best;
  }
}
