import { type BrowserContext, test as base } from "@playwright/test";

/** Vercel BotID's script (src/instrumentation-client.ts), which only exists on Vercel. */
export const BOT_CHECK_SCRIPT = "**/149e9513-*/**/c.js*";

/** Answers the way the real script does for its basic check: a small object that goes along in a header. */
const passBotCheck = (context: BrowserContext) =>
  context.route(BOT_CHECK_SCRIPT, (route) => route.fulfill({ body: "window.V_C.push({ b: 1 });", contentType: "text/javascript" }));

/** Playwright's `test` for specs that press a button BotID guards (/apply and /enroll): the script is there in every window. */
export const test = base.extend<object, { botCheck: void }>({
  botCheck: [
    async ({ browser }, use) => {
      const open = browser.newContext.bind(browser);
      browser.newContext = async (options) => {
        const context = await open(options);
        await passBotCheck(context);
        return context;
      };
      await use();
      browser.newContext = open;
    },
    { auto: true, scope: "worker" },
  ],
});
