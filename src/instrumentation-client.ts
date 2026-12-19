import { initBotId } from "botid/client/core";

/**
 * Vercel BotID (Basic, invisible): attaches the BotID headers to the listed requests so the
 * server can call checkBotId(). Only the course sign-up confirm button is protected — its server
 * action (hh69ConfirmBooking) POSTs to the page path, /enroll/<link name>. A route that calls
 * checkBotId() but is not listed here gets isBot: true for every request, so keep this list and
 * those calls in step. Skipped when NODE_ENV is development; Vercel routes BotID's own script paths itself.
 */
initBotId({
  protect: [{ method: "POST", path: "/enroll/*" }],
});
