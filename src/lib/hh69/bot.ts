import { checkBotId } from "botid/server";

type Hh69BotCheck = () => Promise<{ isBot: boolean }>;

/** Longest we wait for BotID before letting the confirm through (Basic checks normally take a few ms). */
export const HH69_BOT_CHECK_TIMEOUT_MS = 3000;

/**
 * Vercel BotID check for the confirm button (Basic mode: automatic on Vercel, nothing to set up).
 * The client side is src/instrumentation-client.ts, which must list POST /half-half-69 — without
 * it every request here would come back as a bot.
 *
 * Fail-closed only on an explicit verdict: `isBot: true` blocks the confirm (the applicant sees
 * "ยืนยันตัวตนไม่ผ่าน กรุณาลองใหม่" and can press confirm again). If the check itself throws or
 * hangs (BotID/Vercel API outage, OIDC token missing), we log and let the request through: with
 * ~500 people confirming in the same minute, an outage of the bot check must not stop
 * registration. hh69.book_rounds still applies its per-employee-id limit (and the roster check
 * when the cohort requires it) to anything that slips through during an outage.
 *
 * In development (NODE_ENV !== "production") checkBotId() always answers "human".
 */
export async function hh69IsBot(check: Hh69BotCheck = checkBotId, timeoutMs = HH69_BOT_CHECK_TIMEOUT_MS): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`no answer within ${timeoutMs} ms`)), timeoutMs);
    });
    const verdict = await Promise.race([check(), timeout]);
    return verdict.isBot === true;
  } catch (error) {
    console.error("[hh69] BotID check failed, letting the request through:", error instanceof Error ? error.message : error);
    return false;
  } finally {
    clearTimeout(timer);
  }
}
