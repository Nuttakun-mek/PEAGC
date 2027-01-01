// What a push shows: the notification's subject and the start of its text, and the page it opens.
// Pure, so it is unit-tested; the sending is in app/api/push/dispatch.

export type PushPayload = { body: string; tag: string; title: string; url: string };

const BODY_MAX = 160;

/**
 * Where tapping it goes: the notification's own page when it has one on this site (a path under
 * /member, nothing else), else the inbox on the member page (every notification is listed there).
 */
export function pushUrl(link?: string | null) {
  return typeof link === "string" && /^\/member(?:[/?#][\w\-./?#=&%]*)?$/.test(link) && !link.includes("//") ? link : "/member#inbox";
}

export function pushPayload(note: { body: string | null; link?: string | null; notification_type: string; subject: string | null }, id: string): PushPayload {
  const text = (note.body ?? "").replace(/\s+/g, " ").trim();
  return {
    body: text.length > BODY_MAX ? `${text.slice(0, BODY_MAX - 1)}…` : text,
    tag: `${note.notification_type}:${id}`,
    title: (note.subject ?? "").trim() || "ชมรมกอล์ฟ PEA มีแจ้งเตือนใหม่",
    url: pushUrl(note.link),
  };
}

/** A push service answers 404 or 410 when the device turned it off or the browser was reset. */
export function pushDeviceGone(statusCode: number | undefined) {
  return statusCode === 404 || statusCode === 410;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The dispatch body `{ "id": "<uuid>" }` → the id, or null. */
export function dispatchId(body: unknown) {
  const id = body && typeof body === "object" ? (body as { id?: unknown }).id : null;
  return typeof id === "string" && UUID.test(id) ? id.toLowerCase() : null;
}

/** A subscription the browser handed over (PushSubscription.toJSON()), checked before saving. */
export function parseSubscription(value: unknown): { auth: string; endpoint: string; p256dh: string } | null {
  if (!value || typeof value !== "object") return null;
  const { endpoint, keys } = value as { endpoint?: unknown; keys?: { auth?: unknown; p256dh?: unknown } };
  if (typeof endpoint !== "string" || !/^https:\/\/[^\s]+$/.test(endpoint) || endpoint.length > 1000) return null;
  const p256dh = keys?.p256dh;
  const auth = keys?.auth;
  const b64url = /^[A-Za-z0-9_-]+={0,2}$/;
  if (typeof p256dh !== "string" || typeof auth !== "string" || !b64url.test(p256dh) || !b64url.test(auth)) return null;
  if (p256dh.length < 40 || p256dh.length > 200 || auth.length < 10 || auth.length > 100) return null;
  return { auth, endpoint, p256dh };
}
