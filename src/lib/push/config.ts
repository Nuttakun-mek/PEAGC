import "server-only";

// แจ้งเตือนบนมือถือ (Web Push, migration 20261224160000). The club's VAPID key pair identifies this
// site to the browsers' push services. Without all three settings the feature stays hidden and
// nothing is sent.
//   VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY: from `npx web-push generate-vapid-keys`
//   VAPID_SUBJECT: a contact the push services can reach, "mailto:…" or "https://…"
export type PushConfig = { privateKey: string; publicKey: string; subject: string };

export function pushConfig(): PushConfig | null {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject = process.env.VAPID_SUBJECT?.trim();
  if (!publicKey || !privateKey || !subject || !/^(mailto:|https:\/\/)/.test(subject)) return null;
  return { privateKey, publicKey, subject };
}

/** Only the public half, for the browser. */
export function pushPublicKey() {
  return pushConfig()?.publicKey ?? null;
}
