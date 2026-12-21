import { describe, expect, it } from "vitest";

import { hh69ApplicantName } from "./admin";
import { realNickname, withoutEmptyNickname } from "./nickname";

describe("nicknames", () => {
  it("does not take a placeholder for a name", () => {
    for (const value of ["-", " - ", "--", ".", "", null, undefined, "ไม่มี", "N/A"]) expect(realNickname(value)).toBeNull();
    expect(realNickname(" ลี่ ")).toBe("ลี่");
    expect(realNickname("Q")).toBe("Q");
  });

  it("leaves the placeholder out of full names", () => {
    expect(hh69ApplicantName({ first_name: "สมชาย", last_name: "ใจดี", nickname: "-" })).toBe("สมชาย ใจดี");
    expect(hh69ApplicantName({ first_name: "สมชาย", last_name: "ใจดี", nickname: "ชาย" })).toBe("สมชาย ใจดี (ชาย)");
    expect(withoutEmptyNickname("สมชาย ใจดี (-)")).toBe("สมชาย ใจดี");
    expect(withoutEmptyNickname("สมชาย ใจดี (ชาย)")).toBe("สมชาย ใจดี (ชาย)");
    expect(withoutEmptyNickname("สมชาย ใจดี")).toBe("สมชาย ใจดี");
  });
});
