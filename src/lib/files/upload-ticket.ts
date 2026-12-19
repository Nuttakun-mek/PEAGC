// Signed tickets for direct uploads. The server hands one out with the signed upload URL; the form
// sends it back instead of the file. Only the user it was issued to, for the same kind of upload,
// within its lifetime, can finalize the object it names. HMAC-SHA256 with a key derived from the
// Supabase secret key, so there is nothing extra to configure. Pure apart from node:crypto.

import { createHmac, timingSafeEqual } from "node:crypto";

import { type DirectUploadTarget, isDirectUploadTarget, isPathAllowedFor } from "./direct-upload";

export type UploadTicketClaims = {
  /** Epoch milliseconds. */
  expiresAt: number;
  path: string;
  target: DirectUploadTarget;
  userId: string;
};

export type UploadTicketProblem = "malformed" | "bad-signature" | "expired" | "wrong-user" | "wrong-target" | "bad-path";

export type UploadTicketCheck = { ok: true; claims: UploadTicketClaims } | { ok: false; reason: UploadTicketProblem };

const VERSION = "v1";

/** Ticket key derived from a server secret (never the secret itself). */
export function deriveUploadTicketKey(serverSecret: string) {
  return createHmac("sha256", serverSecret).update("peagc:direct-upload-ticket:v1").digest();
}

function sign(body: string, key: Buffer) {
  return createHmac("sha256", key).update(`${VERSION}.${body}`).digest("base64url");
}

export function signUploadTicket(claims: UploadTicketClaims, key: Buffer) {
  const body = Buffer.from(JSON.stringify({ p: claims.path, t: claims.target, u: claims.userId, x: claims.expiresAt })).toString("base64url");
  return `${VERSION}.${body}.${sign(body, key)}`;
}

export function verifyUploadTicket(
  ticket: string,
  {
    clubId,
    key,
    now = Date.now(),
    target,
    userId,
  }: { clubId?: string | null; key: Buffer; now?: number; target: DirectUploadTarget; userId: string },
): UploadTicketCheck {
  const parts = ticket.split(".");
  if (parts.length !== 3 || parts[0] !== VERSION || !parts[1] || !parts[2]) return { ok: false, reason: "malformed" };

  const expected = Buffer.from(sign(parts[1], key));
  const given = Buffer.from(parts[2]);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return { ok: false, reason: "bad-signature" };

  let raw: { p?: unknown; t?: unknown; u?: unknown; x?: unknown };
  try {
    raw = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
  } catch {
    return { ok: false, reason: "malformed" };
  }
  if (typeof raw.p !== "string" || typeof raw.u !== "string" || typeof raw.x !== "number" || !isDirectUploadTarget(raw.t)) {
    return { ok: false, reason: "malformed" };
  }
  const claims: UploadTicketClaims = { expiresAt: raw.x, path: raw.p, target: raw.t, userId: raw.u };

  if (claims.userId !== userId) return { ok: false, reason: "wrong-user" };
  if (claims.target !== target) return { ok: false, reason: "wrong-target" };
  if (!(claims.expiresAt > now)) return { ok: false, reason: "expired" };
  if (!isPathAllowedFor(target, claims.path, { clubId })) return { ok: false, reason: "bad-path" };
  return { claims, ok: true };
}
