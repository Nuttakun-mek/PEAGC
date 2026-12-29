import { describe, expect, it } from "vitest";

import { defaultRules } from "./engine";
import { type TeeInput, holeProblems, readHoleNumbers, teeDescription, teeProblem, teesInUse } from "./courses";

const pars = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 4, 3, 5, 4, 4, 3, 4, 5];
const strokeIndex = [7, 11, 15, 1, 5, 13, 17, 9, 3, 8, 12, 16, 2, 6, 14, 18, 10, 4];
const yards = [382, 410, 165, 520, 395, 401, 172, 388, 541, 377, 402, 158, 533, 390, 415, 181, 399, 512];
const nothing = Array.from({ length: 18 }, () => null);

describe("reading 18 numbers", () => {
  it("takes spaces, commas, tabs, line breaks and Thai digits", () => {
    expect(readHoleNumbers("si", strokeIndex.join(" "))).toEqual(strokeIndex);
    expect(readHoleNumbers("si", strokeIndex.join(","))).toEqual(strokeIndex);
    expect(readHoleNumbers("si", strokeIndex.join("\t"))).toEqual(strokeIndex);
    expect(readHoleNumbers("si", strokeIndex.join("\r\n"))).toEqual(strokeIndex);
    expect(readHoleNumbers("si", "๗ ๑๑ ๑๕ ๑")).toEqual([7, 11, 15, 1]);
  });

  it("takes pars run together", () => {
    expect(readHoleNumbers("par", "443544345\n443544345")).toEqual(pars);
    expect(readHoleNumbers("par", "4")).toEqual([4]);
  });

  it("leaves out the words and totals of a printed card", () => {
    const row = (name: string, values: number[], out: string, total: string) => `${name} ${values.slice(0, 9).join(" ")} ${out} ${values.slice(9).join(" ")} ${total}`;
    expect(readHoleNumbers("par", row("PAR", pars, "36", "36 72"))).toEqual(pars);
    expect(readHoleNumbers("yards", row("White", yards, "3,374", "3,367 6,741"))).toEqual(yards);
    expect(readHoleNumbers("yards", yards.join(","))).toEqual(yards);
  });

  it("finds nothing in an empty text", () => {
    expect(readHoleNumbers("par", " , ")).toEqual([]);
  });
});

describe("what is wrong in a row", () => {
  it("is nothing for a real card, and nothing while it is being typed", () => {
    expect(holeProblems("par", pars)).toBeNull();
    expect(holeProblems("si", strokeIndex)).toBeNull();
    expect(holeProblems("si", [7, 11, ...nothing.slice(2)])).toBeNull();
  });

  it("names the holes with the same SI, and the number that is left over", () => {
    const repeated = strokeIndex.with(9, 7); // hole 10 should be 8
    expect(holeProblems("si", repeated)).toEqual({ holes: [1, 10], text: "เลข 7 ซ้ำที่หลุม 1 และ 10 · ยังไม่ได้ใช้เลข 8" });
  });

  it("names the holes outside the range", () => {
    expect(holeProblems("par", pars.with(2, 2).with(4, 7))).toEqual({ holes: [3, 5], text: "พาร์ ต้องเป็นเลข 3-6 แก้หลุม 3, 5" });
    expect(holeProblems("si", strokeIndex.with(0, 19))?.holes).toEqual([1]);
    expect(holeProblems("yards", yards.with(17, 5120))?.holes).toEqual([18]);
  });
});

describe("a tee that can be saved", () => {
  const tee: TeeInput = { courseRating: 71.2, name: "ทีขาว", pars, slopeRating: 125, strokeIndex, yards };

  it("needs a name, 18 pars and SI 1-18; rating and yards are optional", () => {
    expect(teeProblem(tee)).toBeNull();
    expect(teeProblem({ ...tee, courseRating: null, slopeRating: null, yards: nothing })).toBeNull();
    expect(teeProblem({ ...tee, name: " " })?.field).toBe("name");
  });

  it("says which field to go to", () => {
    expect(teeProblem({ ...tee, pars: [...pars.slice(0, 17), null] })).toEqual({ field: "par18", message: "ใส่พาร์ ให้ครบ 18 หลุม ยังขาดหลุม 18" });
    expect(teeProblem({ ...tee, strokeIndex: strokeIndex.with(9, 7) })?.field).toBe("si1");
    expect(teeProblem({ ...tee, yards: [380, ...nothing.slice(1)] })?.field).toBe("yards2");
  });

  it("wants ratings in range and as a pair", () => {
    expect(teeProblem({ ...tee, slopeRating: 200 })?.field).toBe("slopeRating");
    expect(teeProblem({ ...tee, courseRating: Number.NaN })?.field).toBe("courseRating");
    expect(teeProblem({ ...tee, courseRating: null })?.field).toBe("courseRating");
  });
});

describe("the tees of an event", () => {
  const white = { archived_at: null, id: "white" };
  const red = { archived_at: null, id: "red" };
  const old = { archived_at: "2026-01-01T00:00:00Z", id: "old" };
  const event = { defaultTeeId: "white", divisionTees: { หญิง: "red" }, divisions: ["ชาย", "หญิง", "อาวุโส"] };

  it("say who plays which", () => {
    expect(teesInUse([red, white], event)).toEqual([
      { divisions: ["ชาย", "อาวุโส"], tee: white },
      { divisions: ["หญิง"], tee: red },
    ]);
  });

  it("are the event's tee alone without divisions, also when it has been removed from the list since", () => {
    expect(teesInUse([old], { defaultTeeId: "old", divisionTees: {}, divisions: [] })).toEqual([{ divisions: [], tee: old }]);
    expect(teesInUse([white], { defaultTeeId: null, divisionTees: {}, divisions: [] })).toEqual([]);
  });

  it("fall back to the event's tee when a division's own tee was removed", () => {
    expect(teesInUse([white, old], { ...event, divisionTees: { หญิง: "old" } })).toEqual([{ divisions: event.divisions, tee: white }]);
  });
});

it("describes a tee", () => {
  expect(teeDescription({ course_rating: 71.2, name: "ทีขาว", par: defaultRules.pars, slope_rating: 125 })).toBe("ทีขาว · พาร์ 72 · CR 71.2 / Slope 125");
});
