import { describe, expect, it, vi } from "vitest";

import { parseCardInputs } from "@/lib/scoring/data";

vi.mock("server-only", () => ({}));

describe("parseCardInputs", () => {
  it("takes 1 to 20, blanks and picked-up balls for 18 holes", () => {
    const card = parseCardInputs(["4", " ", "X", "nr", "-", "20"]);
    expect(card.strokes.slice(0, 7)).toEqual([4, null, null, null, null, 20, null]);
    expect(card.pickups.slice(0, 7)).toEqual([false, false, true, true, true, false, false]);
    expect([card.strokes.length, card.pickups.length, card.invalid]).toEqual([18, 18, false]);
  });

  it("says when a hole cannot be right", () => {
    for (const typed of ["0", "21", "4.5", "สี่"]) expect(parseCardInputs(["4", typed]).invalid, typed).toBe(true);
  });
});
