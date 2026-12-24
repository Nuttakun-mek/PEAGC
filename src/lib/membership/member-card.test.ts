import { describe, expect, it } from "vitest";

import { CARD_TOKEN, cardStateLabel, memberCardUrl } from "./member-card";

describe("member card", () => {
  it("names the card states in Thai", () => {
    expect(cardStateLabel("active")).toBe("ใช้งาน");
    expect(cardStateLabel("expired")).toBe("หมดอายุ");
    expect(cardStateLabel("pending_verification")).toBe("รอตรวจ");
    expect(cardStateLabel("something-new")).toBe("something-new");
  });

  it("builds the QR address and accepts only 64 hex characters as a token", () => {
    expect(memberCardUrl("https://peagc.example/", "a".repeat(64))).toBe(`https://peagc.example/card/${"a".repeat(64)}`);
    expect(CARD_TOKEN.test("a".repeat(64))).toBe(true);
    expect(CARD_TOKEN.test("A".repeat(64))).toBe(false);
    expect(CARD_TOKEN.test("a".repeat(63))).toBe(false);
  });
});
