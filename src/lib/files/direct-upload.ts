// Direct-to-storage uploads, shared by the browser and the server (pure, no Node or Supabase).
//
// A Vercel function takes at most 4.5 MB per request, so a big PDF or photo cannot travel inside
// the form. Instead the browser asks for a short-lived signed upload URL, sends the file straight
// to the private bucket (with real progress), and the form carries only a signed ticket naming the
// object. The server then downloads the object, checks it like any upload and records it.
// Small files keep going inside the form: no extra round trip, and it is the fallback when the
// signed URL cannot be had.

import type { FileKind } from "./sniff";

/** Largest file accepted from a phone (audit: PDF up to 10 MB; scorecards 10 MB). */
export const DIRECT_UPLOAD_MAX_BYTES = 10 * 1024 * 1024;
/** Largest file sent inside the form itself (Vercel rejects request bodies over 4.5 MB). */
export const INLINE_UPLOAD_MAX_BYTES = 4 * 1024 * 1024;
/** Files up to this size always go inside the form (compressed photos, most slips). */
export const DIRECT_UPLOAD_MIN_BYTES = 1024 * 1024;
/** How long the form may wait between the upload and "ส่ง" before the ticket expires. */
export const DIRECT_UPLOAD_TICKET_TTL_MS = 6 * 60 * 60 * 1000;
/** Uploaded objects that no `files` row points at after this long are deleted by the daily cron. */
export const ABANDONED_UPLOAD_AGE_MS = 24 * 60 * 60 * 1000;

export type DirectUploadTarget = "slip" | "scorecard";

export type DirectUploadTargetRule = {
  allowed: readonly FileKind[];
  bucket: string;
  maxBytes: number;
};

export const directUploadTargets: Record<DirectUploadTarget, DirectUploadTargetRule> = {
  // Scorecard photos: private bucket whose storage policies key on the first folder = club id,
  // so the path category is the club.
  scorecard: { allowed: ["jpeg", "png", "webp"], bucket: "scorecards", maxBytes: DIRECT_UPLOAD_MAX_BYTES },
  // Transfer slips: path category is the payment purpose (as storePaymentSlip uses).
  slip: { allowed: ["jpeg", "png", "webp", "pdf"], bucket: "payment-proofs", maxBytes: DIRECT_UPLOAD_MAX_BYTES },
};

export const slipPathCategories = ["event", "lesson_package", "membership_fee", "other"] as const;
export type SlipPathCategory = (typeof slipPathCategories)[number];

export function isDirectUploadTarget(value: unknown): value is DirectUploadTarget {
  return value === "slip" || value === "scorecard";
}

const kindByMime: Record<string, FileKind> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpeg",
  "image/png": "png",
  "image/webp": "webp",
};

export const extByKind: Record<FileKind, string> = { jpeg: "jpg", pdf: "pdf", png: "png", webp: "webp" };
export const mimeByKind: Record<FileKind, string> = {
  jpeg: "image/jpeg",
  pdf: "application/pdf",
  png: "image/png",
  webp: "image/webp",
};

export function kindFromMime(mime: string | null | undefined): FileKind | null {
  return kindByMime[(mime ?? "").toLowerCase().split(";")[0].trim()] ?? null;
}

const uuidPattern = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const pathPattern = new RegExp(`^([a-z0-9_-]{1,64})/(\\d{4})/(0[1-9]|1[0-2])/(${uuidPattern})\\.(jpg|png|webp|pdf)$`);
const objectNamePattern = new RegExp(`^${uuidPattern}\\.(jpg|png|webp|pdf)$`);

export type UploadPathParts = { category: string; ext: string; id: string; month: string; year: string };

/** `{category}/{yyyy}/{mm}/{uuid}.{ext}` → its parts; anything else (`..`, extra folders, upper case) → null. */
export function parseUploadPath(path: string): UploadPathParts | null {
  const match = pathPattern.exec(path);
  if (!match) return null;
  return { category: match[1], ext: match[5], id: match[4], month: match[3], year: match[2] };
}

/**
 * Is `path` a path this target may finalize? The extension must be one of the target's types and
 * the category one it uses: a slip purpose, or (scorecards) the caller's club id.
 */
export function isPathAllowedFor(target: DirectUploadTarget, path: string, { clubId }: { clubId?: string | null } = {}): boolean {
  const parts = parseUploadPath(path);
  if (!parts) return false;
  const rule = directUploadTargets[target];
  if (!rule.allowed.some((kind) => extByKind[kind] === parts.ext)) return false;
  if (target === "slip") return (slipPathCategories as readonly string[]).includes(parts.category);
  return Boolean(clubId) && parts.category === clubId?.toLowerCase();
}

/** Category segment of a new direct upload path, or null when the request does not fit the target. */
export function directUploadCategory(target: DirectUploadTarget, { clubId, purpose }: { clubId?: string | null; purpose?: string | null }) {
  if (target === "scorecard") return clubId && new RegExp(`^${uuidPattern}$`).test(clubId.toLowerCase()) ? clubId.toLowerCase() : null;
  return (slipPathCategories as readonly string[]).includes(purpose ?? "") ? (purpose as SlipPathCategory) : "other";
}

// ---------- browser: how to send a picked file ----------

export type UploadMode = "inline" | "direct" | "too-large";

/**
 * How a file of `size` bytes reaches the server. Small files stay in the form. Bigger ones go
 * straight to storage when that is available (`direct`); without it, only files that fit a
 * Vercel request (4 MB) can be sent.
 */
export function chooseUploadMode(size: number, { direct, maxBytes = DIRECT_UPLOAD_MAX_BYTES }: { direct: boolean; maxBytes?: number }): UploadMode {
  if (size > maxBytes) return "too-large";
  if (size <= DIRECT_UPLOAD_MIN_BYTES) return "inline";
  if (direct) return "direct";
  return size <= INLINE_UPLOAD_MAX_BYTES ? "inline" : "too-large";
}

/** After the signed URL or the upload itself failed: send it in the form if it fits, else give up. */
export function fallbackAfterDirectFailure(size: number): "inline" | "failed" {
  return size <= INLINE_UPLOAD_MAX_BYTES ? "inline" : "failed";
}

/** Largest file the picker can take. */
export function uploadLimitBytes(direct: boolean) {
  return direct ? DIRECT_UPLOAD_MAX_BYTES : INLINE_UPLOAD_MAX_BYTES;
}

// ---------- server: reading the form ----------

/** A file that is already in storage; the ticket says which object and who uploaded it. */
export type DirectUploadRef = { directTicket: string };

/** Either a file sent inside the form or a direct upload ticket. */
export type UploadSource = File | DirectUploadRef;

export function isDirectUploadRef(value: unknown): value is DirectUploadRef {
  return typeof value === "object" && value !== null && typeof (value as DirectUploadRef).directTicket === "string";
}

/** Form field that carries the ticket next to the file input `name`. */
export function directUploadField(name: string) {
  return `${name}Upload`;
}

/** The file of input `name`: the file in the form, else its direct upload ticket, else null. */
export function readUploadSource(formData: FormData, name: string): UploadSource | null {
  const file = formData.get(name);
  if (file instanceof File && file.size > 0) return file;
  const ticket = formData.get(directUploadField(name));
  if (typeof ticket === "string" && ticket.trim() && ticket.length <= 2048) return { directTicket: ticket.trim() };
  return null;
}

// ---------- server: daily cleanup of uploads nobody finalized ----------

/** Folders the cleanup lists: each category in the month of `now` and the month before (Bangkok). */
export function abandonedUploadFolders(categories: readonly string[], now: Date) {
  const shifted = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  const months = [0, 1].map((back) => {
    const date = new Date(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth() - back, 1));
    return `${date.getUTCFullYear()}/${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
  });
  return categories.flatMap((category) => months.map((month) => `${category}/${month}`));
}

type ListedObject = { created_at: string | null; id: string | null; name: string };

/** Objects in a listed folder that look like uploads and are older than a day. */
export function pickStaleUploads(folder: string, objects: readonly ListedObject[], now: Date, minAgeMs = ABANDONED_UPLOAD_AGE_MS) {
  return objects
    .filter((object) => object.id && objectNamePattern.test(object.name))
    .filter((object) => {
      const created = object.created_at ? Date.parse(object.created_at) : Number.NaN;
      return Number.isFinite(created) && now.getTime() - created >= minAgeMs;
    })
    .map((object) => `${folder}/${object.name}`);
}
