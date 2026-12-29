import { initBotId } from "botid/client/core";

/**
 * Vercel BotID (Basic, invisible): attaches the BotID headers to the listed requests so the
 * server can call checkBotId(). Protected: the course sign-up confirm button (hh69ConfirmBooking
 * POSTs to the page path, /enroll/<link name>) and the competition entry form (/apply/<link name>,
 * and /apply for looking an entry up by number and phone). A route that calls
 * checkBotId() but is not listed here gets isBot: true for every request, so keep this list and
 * those calls in step. Skipped when NODE_ENV is development; Vercel routes BotID's own script paths itself.
 */
initBotId({
  protect: [
    { method: "POST", path: "/enroll/*" },
    { method: "POST", path: "/apply" },
    { method: "POST", path: "/apply/*" },
  ],
});

/**
 * BotID fetches its script at the first protected press. When that fails (a weak signal) the press fails and the page
 * says so, but the dead script tag stays and the next press would wait for it for ever. BotID starts over whenever the
 * page comes back to the front, so tell it (and nobody else: the page's own listeners are on `document`) that it did.
 */
window.addEventListener(
  "error",
  ({ target }) => {
    if (target instanceof HTMLScriptElement && target.src.includes("/a-4-a/c.js")) window.dispatchEvent(new Event("visibilitychange"));
  },
  true,
);
