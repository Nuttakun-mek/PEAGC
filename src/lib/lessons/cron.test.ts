import { describe, expect, it } from "vitest";

import { runProjectCron } from "./cron";

const answer = (error: { code?: string; message: string } | null) => runProjectCron(async () => ({ data: 1, error }));

describe("the project queues in the daily job", () => {
  it("does not fail the job while the function or the schema is not installed", async () => {
    for (const code of ["PGRST202", "PGRST106"]) {
      expect(await answer({ code, message: "missing" })).toEqual({ ok: true, steps: ["sweep_waits", "queue_class_reminders"].map((step) => ({ ok: true, skipped: "schema-outdated", step })) });
    }
  });

  it("reports what the function answers, and real failures", async () => {
    expect(await answer(null)).toEqual({ ok: true, steps: ["sweep_waits", "queue_class_reminders"].map((step) => ({ ok: true, result: 1, step })) });
    expect((await answer({ code: "P0001", message: "broken" })).ok).toBe(false);
  });
});
