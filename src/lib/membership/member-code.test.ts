import { describe, expect, it } from "vitest";

import { formatMemberCode, MEMBER_CODE_INPUT_PATTERN, parseMemberCode } from "./member-code";

describe("formatMemberCode", () => {
  it("pads to 4 digits", () => {
    expect(formatMemberCode(1)).toBe("PEAGC-0001");
    expect(formatMemberCode(100)).toBe("PEAGC-0100");
    expect(formatMemberCode(9999)).toBe("PEAGC-9999");
  });

  it("writes 5+ digit numbers in full instead of truncating", () => {
    expect(formatMemberCode(10000)).toBe("PEAGC-10000");
    expect(formatMemberCode(123456)).toBe("PEAGC-123456");
  });
});

describe("parseMemberCode", () => {
  it("accepts the bare number or the full code in any case", () => {
    for (const input of ["100", "0100", "00100", "PEAGC-0100", "peagc-100", "PEAGC100", " PEAGC-0100 "]) {
      expect(parseMemberCode(input)).toEqual({ code: "PEAGC-0100", ok: true });
    }
  });

  it("treats a blank field as not given", () => {
    expect(parseMemberCode("")).toEqual({ code: null, ok: true });
    expect(parseMemberCode("   ")).toEqual({ code: null, ok: true });
    expect(parseMemberCode(null)).toEqual({ code: null, ok: true });
  });

  it("rejects other prefixes, zero and non-numbers", () => {
    for (const input of ["ABC-0100", "PEAGC-", "0", "PEAGC-0000", "12a", "PEAGC-1234567", "-5"]) {
      expect(parseMemberCode(input).ok).toBe(false);
    }
  });
});

describe("MEMBER_CODE_INPUT_PATTERN", () => {
  const matches = (value: string) => new RegExp(`^(?:${MEMBER_CODE_INPUT_PATTERN})$`).test(value);
  it("lets the browser accept every shape the server accepts", () => {
    for (const input of ["100", "0100", "PEAGC-0100", "peagc-100", "PEAGC100"]) expect(matches(input)).toBe(true);
    expect(matches("ABC-1")).toBe(false);
  });
});
