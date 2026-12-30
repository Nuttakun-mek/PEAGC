import { describe, expect, it, vi } from "vitest";

import type { Hh69Db } from "./admin-data";
import { changedMoveSets, defaultLearnerRules, hasMovePair, learnerRulesMessage, loadCheckinMinutes, moveSetField, parseLearnerRules, type RuleNumber, ruleNumbers } from "./learner-rules";

function form(values: Record<string, string> = {}) {
  const data = new FormData();
  data.set("move_scope", "same_period");
  for (const key of Object.keys(ruleNumbers) as RuleNumber[]) data.set(key, String(defaultLearnerRules[key]));
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

describe("parseLearnerRules", () => {
  it("reads unticked switches as off and ticked ones as on", () => {
    expect(parseLearnerRules(form())).toEqual({ value: defaultLearnerRules });
    expect(parseLearnerRules(form({ move_scope: "chosen", self_move_enabled: "on", waitlist_enabled: "on" }))).toEqual({
      value: { ...defaultLearnerRules, move_scope: "chosen", self_move_enabled: true, waitlist_enabled: true },
    });
  });

  it.each(Object.keys(ruleNumbers) as RuleNumber[])("keeps %s within the limits of the database", (key) => {
    const { max, min } = ruleNumbers[key];
    expect(parseLearnerRules(form({ [key]: String(min) }))).toMatchObject({ value: { [key]: min } });
    expect(parseLearnerRules(form({ [key]: String(max) }))).toMatchObject({ value: { [key]: max } });
    for (const wrong of ["", "1.5", "abc", String(min - 1), String(max + 1)]) {
      expect(parseLearnerRules(form({ [key]: wrong }))).toEqual({ status: `rules-${key}` });
    }
    expect(learnerRulesMessage(`rules-${key}`)?.text).toContain(`${min}–${max}`);
  });

  it("reads the two notice switches", () => {
    expect(parseLearnerRules(form({ announce_free_places: "on", announce_new_classes: "on" }))).toEqual({
      value: { ...defaultLearnerRules, announce_free_places: true, announce_new_classes: true },
    });
    expect(defaultLearnerRules.announce_free_places || defaultLearnerRules.announce_new_classes).toBe(false);
  });

  it("refuses an unknown scope", () => {
    expect(parseLearnerRules(form({ move_scope: "all" }))).toEqual({ status: "rules-move_scope" });
  });
});

describe("move sets", () => {
  const rounds = [
    { id: "a", move_set: null },
    { id: "b", move_set: 1 },
    { id: "c", move_set: 2 },
    { id: "d", move_set: 2 },
  ];

  it("saves only the groups that change, and leaves out a group the form did not hold", () => {
    const data = form({ [moveSetField("a")]: "1", [moveSetField("b")]: "1", [moveSetField("c")]: "" });
    expect(changedMoveSets(data, rounds)).toEqual({ value: new Map([[1, ["a"]], [null, ["c"]]]) });
  });

  it("refuses a number outside 1-20", () => {
    for (const wrong of ["0", "21", "x"]) expect(changedMoveSets(form({ [moveSetField("a")]: wrong }), rounds)).toEqual({ status: "rules-move_set" });
  });

  it("knows whether any two groups can change places", () => {
    expect(hasMovePair(rounds)).toBe(true);
    expect(hasMovePair(rounds.slice(0, 3))).toBe(false);
    expect(hasMovePair([{ move_set: null }, { move_set: null }])).toBe(false);
  });
});

describe("learnerRulesMessage", () => {
  it("answers only its own statuses", () => {
    expect(learnerRulesMessage("cohort-saved")).toBeNull();
    expect(learnerRulesMessage(undefined)).toBeNull();
    expect(learnerRulesMessage("rules-saved")?.tone).toBe("success");
    expect(learnerRulesMessage("rules-toString")?.tone).toBe("error");
  });
});

describe("loadCheckinMinutes", () => {
  const database = (answer: object) => {
    const rpc = vi.fn().mockResolvedValue(answer);
    return { db: { rpc } as unknown as Hh69Db, rpc };
  };

  it("asks once for each project", async () => {
    const { db, rpc } = database({ data: [{ checkin_open_minutes: 0, id: "a" }], error: null });
    expect(await loadCheckinMinutes(db, ["a", "b", "a"])).toEqual(new Map([["a", 0]]));
    expect(rpc).toHaveBeenCalledExactlyOnceWith("checkin_minutes", { cohort_ids: ["a", "b"] });
  });

  it("is empty before the migration and when no class is shown", async () => {
    const { db, rpc } = database({ data: null, error: { code: "PGRST202" } });
    expect((await loadCheckinMinutes(db, ["a"])).size).toBe(0);
    rpc.mockClear();
    expect((await loadCheckinMinutes(db, [])).size).toBe(0);
    expect(rpc).not.toHaveBeenCalled();
  });
});
