import { createECDH, randomBytes } from "node:crypto";
import type http from "node:http";
import https from "node:https";
import type { AddressInfo } from "node:net";

import { expect, type Page, test } from "@playwright/test";

import { cleanup, createLogin, ensureClub, withDb } from "../support/local-db";
import { e2ePushTls } from "../support/local-env";

/**
 * แจ้งเตือนบนมือถือ (Web Push). A member turns it on for their browser from the inbox section; the
 * site then sends each new notification, once and only while fresh, to a push service, which here
 * is a small local https server standing in for Google's or Apple's (the test server trusts its
 * throwaway certificate). The browser's own push service is
 * replaced by a stand-in too (a headless browser has none). Local database only.
 */

type Login = { email: string; id: string; password: string };
let member: Login;
let memberId: string;
let clubId: string;
let pushServer: https.Server;
let pushUrl: string;
let answer = 201;
const received: Array<{ headers: http.IncomingHttpHeaders; path: string; size: number }> = [];

test.describe.configure({ mode: "serial" });

const query = <T extends Record<string, unknown>>(sql: string, params: unknown[] = []) => withDb(async (db) => (await db.query(sql, params)).rows as T[]);

test.beforeAll(async () => {
  await withDb(async (db) => {
    await cleanup(db);
    clubId = await ensureClub(db);
  });
  member = await createLogin("push-member");
  await query("insert into public.profiles (id, display_name) values ($1, 'แจ้ง ทดสอบ') on conflict (id) do nothing", [member.id]);
  await query("insert into public.user_roles (club_id, user_id, role_key) values ($1, $2, 'member')", [clubId, member.id]);
  memberId = (
    await query<{ id: string }>(
      `insert into public.members (club_id, user_id, full_name, first_name, last_name, email, status, member_type_id, pdpa_consent_at)
       values ($1, $2, 'แจ้ง ทดสอบ', 'แจ้ง', 'ทดสอบ', $3, 'active', (select id from public.member_types where club_id = $1 and not is_instructor), now()) returning id`,
      [clubId, member.id, member.email],
    )
  )[0].id;
  const tls = e2ePushTls();
  pushServer = https.createServer({ cert: tls.cert, key: tls.key }, (request, response) => {
    let size = 0;
    request.on("data", (chunk: Buffer) => (size += chunk.length));
    request.on("end", () => {
      received.push({ headers: request.headers, path: request.url ?? "", size });
      response.writeHead(answer);
      response.end();
    });
  });
  await new Promise<void>((resolve) => pushServer.listen(0, "127.0.0.1", resolve));
  pushUrl = `https://127.0.0.1:${(pushServer.address() as AddressInfo).port}`;
});

test.afterAll(async () => {
  await new Promise((resolve) => pushServer.close(resolve));
  await query("delete from public.push_subscriptions where user_id = $1", [member.id]);
  await withDb(cleanup);
});

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator('form input[name="email"]').fill(member.email);
  await page.locator('form input[name="password"]').fill(member.password);
  await page.getByRole("button", { exact: true, name: "เข้าสู่ระบบ" }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

const devices = () => query<{ device: string | null; endpoint: string }>("select endpoint, device from public.push_subscriptions where user_id = $1", [member.id]);

test("a member turns notifications on for this browser, and off again", async ({ context, page }) => {
  await context.grantPermissions(["notifications"]);
  // The browser's push service, replaced: subscribe() hands back a fixed address and keys. The
  // headless browser also answers "denied" to notifications whatever is granted, so that is stood in too.
  await page.addInitScript(() => {
    Object.defineProperty(Notification, "permission", { get: () => "granted" });
    Notification.requestPermission = async () => "granted";
    const fake = {
      endpoint: "https://push.example.test/e2e-device",
      toJSON: () => ({ endpoint: "https://push.example.test/e2e-device", expirationTime: null, keys: { auth: "AAAAAAAAAAAAAAAAAAAAAA", p256dh: `B${"A".repeat(86)}` } }),
      unsubscribe: async () => {
        localStorage.setItem("e2e-push", "off");
        return true;
      },
    };
    PushManager.prototype.subscribe = async function () {
      localStorage.setItem("e2e-push", "on");
      return fake as unknown as PushSubscription;
    };
    PushManager.prototype.getSubscription = async function () {
      return (localStorage.getItem("e2e-push") === "on" ? fake : null) as unknown as PushSubscription;
    };
  });
  await page.setViewportSize({ height: 812, width: 375 });
  await signIn(page);
  await page.goto("/member#inbox");
  const inbox = page.locator("#inbox");
  await inbox.getByRole("button", { name: "เปิดแจ้งเตือนบนเครื่องนี้" }).click();
  await expect(inbox.getByText("เปิดแจ้งเตือนบนเครื่องนี้แล้ว")).toBeVisible();
  expect(await devices()).toEqual([{ device: expect.stringMatching(/Chrome/), endpoint: "https://push.example.test/e2e-device" }]);
  if (process.env.E2E_SHOTS) await inbox.screenshot({ path: `${process.env.E2E_SHOTS}/push-on-375.png` });
  // The service worker is served fresh and may load nothing else.
  const sw = await page.request.get("/sw.js");
  expect(sw.headers()["cache-control"]).toContain("no-store");

  await page.reload();
  await expect(inbox.getByText("เปิดแจ้งเตือนบนเครื่องนี้แล้ว")).toBeVisible();
  await inbox.getByRole("button", { name: "ปิดบนเครื่องนี้" }).click();
  await expect(inbox.getByRole("button", { name: "เปิดแจ้งเตือนบนเครื่องนี้" })).toBeVisible();
  expect(await devices()).toEqual([]);
});

/** A real device key pair, so the site can encrypt for it. */
function deviceKeys() {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  return { auth: randomBytes(16).toString("base64url"), p256dh: ecdh.getPublicKey().toString("base64url") };
}

const note = async (subject: string) =>
  (
    await query<{ id: string }>(
      "insert into public.member_notifications (club_id, member_id, channel, notification_type, subject, body) values ($1, $2, 'system', 'lesson_update', $3, 'คาบวันเสาร์ย้ายไป 10:00 น.') returning id",
      [clubId, memberId, subject],
    )
  )[0].id;

test("a new notification is pushed once, encrypted, and a device the push service forgot is dropped", async ({ request }) => {
  const keys = deviceKeys();
  await query("insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, device) values ($1, $2, $3, $4, 'ทดสอบ')", [member.id, `${pushUrl}/device-1`, keys.p256dh, keys.auth]);

  expect((await request.post("/api/push/dispatch", { data: { id: "not-an-id" } })).status()).toBe(400);

  const first = await note("คาบเรียนเปลี่ยนเวลา");
  const sent = await request.post("/api/push/dispatch", { data: { id: first } });
  expect(await sent.json()).toEqual({ failed: 0, gone: 0, sent: 1 });
  expect(received).toHaveLength(1);
  expect(received[0].path).toBe("/device-1");
  expect(received[0].headers["content-encoding"]).toBe("aes128gcm");
  expect(received[0].headers.authorization).toMatch(/^vapid t=.+, k=.+/);
  expect(received[0].headers.ttl).toBe("86400");
  expect(received[0].size).toBeGreaterThan(100);

  // The same id again (a retry, or someone replaying it): nothing more goes out.
  expect(await (await request.post("/api/push/dispatch", { data: { id: first } })).json()).toEqual({ sent: 0 });
  expect(received).toHaveLength(1);

  // The push service says the device is gone: it is removed.
  answer = 410;
  const second = await note("ประกาศใหม่");
  expect(await (await request.post("/api/push/dispatch", { data: { id: second } })).json()).toEqual({ failed: 0, gone: 1, sent: 0 });
  expect(await devices()).toEqual([]);
});
