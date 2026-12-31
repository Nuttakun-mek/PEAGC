import { describe, expect, it } from "vitest";

import { defaultRules, playingHandicapFor, rulesForTee } from "./engine";
import { type CourseTeeRow, genderFromTitlePrefix, playerTeeFor, rulesWithDefaultTee, toPlayerTee } from "./tees";

const red: CourseTeeRow = {
  course_id: "course-a",
  course_rating: "69.8",
  id: "red",
  name: "ทีแดง",
  par: defaultRules.pars,
  slope_rating: 118,
  stroke_index: defaultRules.strokeIndex,
};

describe("playerTeeFor", () => {
  const rules = { ...defaultRules, courseId: "course-a", courseRating: 71.2, courseTeeId: "white", slopeRating: 125 };

  it("uses a tee of the competition's course", () => {
    expect(playerTeeFor(rules, red, "course-a")).toEqual(toPlayerTee(red));
    expect(toPlayerTee(red).courseRating).toBe(69.8);
  });

  it("ignores the default tee, other courses and missing rows", () => {
    expect(playerTeeFor(rules, { ...red, id: "white" }, "course-a")).toBeNull();
    expect(playerTeeFor(rules, { ...red, course_id: "course-b" }, "course-b")).toBeNull();
    expect(playerTeeFor(rules, null, "course-a")).toBeNull();
  });

  it("falls back to the event's course for older rules and before rules exist", () => {
    expect(playerTeeFor({ courseId: null, courseTeeId: "white" }, red, "course-a")).not.toBeNull();
    expect(playerTeeFor(null, red, "course-a")).not.toBeNull();
    expect(playerTeeFor(null, red, null)).toBeNull();
  });

  it("gives the course handicap of the player's tee", () => {
    // 18 x 118 / 113 + (69.8 - 72) = 16.60 -> 17; default white: 18 x 125 / 113 - 0.8 = 19.11 -> 19
    expect(playingHandicapFor(rulesForTee(rules, toPlayerTee(red)), 18)).toBe(17);
    expect(playingHandicapFor(rulesForTee(rules, null), 18)).toBe(19);
  });
});

describe("rulesWithDefaultTee", () => {
  it("uses the event's tee until competition rules exist", () => {
    const rules = rulesWithDefaultTee(null, red);
    expect(rules).toMatchObject({ courseId: "course-a", courseRating: 69.8, courseTeeId: "red", slopeRating: 118, teeName: "ทีแดง" });
    const saved = { ...defaultRules, courseRating: 70 };
    expect(rulesWithDefaultTee(saved, red)).toBe(saved);
    expect(rulesWithDefaultTee(null, null)).toBe(defaultRules);
  });
});

describe("genderFromTitlePrefix", () => {
  it.each([
    ["นาง", "female"],
    ["นางสาว", "female"],
    ["น.ส.", "female"],
    [" Mrs. ", "female"],
    ["นาย", "male"],
    ["ด.ช.", "male"],
    ["ดร.", null],
    ["ว่าที่ ร.ต.", null],
    ["", null],
    [null, null],
  ])("%s", (prefix, expected) => {
    expect(genderFromTitlePrefix(prefix)).toBe(expected);
  });
});
