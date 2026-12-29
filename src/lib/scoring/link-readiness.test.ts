import { describe, expect, it } from "vitest";

import { type LinkCheckInput, linkPhase, linkReadiness, linkWorks } from "@/lib/scoring/link-readiness";

const ready: LinkCheckInput = {
  archived: false,
  competitionStatus: "scoring",
  eventDate: "2027-01-10",
  eventStatus: "open",
  groups: 9,
  linksMissing: 0,
  linksOff: 0,
  playerScoring: true,
  playersWithoutGroup: 0,
  playersWithoutPhone: [],
  today: "2027-01-10",
};
const ids = (input: Partial<LinkCheckInput>) => linkReadiness({ ...ready, ...input }).problems.map((problem) => problem.id);

describe("linkPhase", () => {
  it("opens on the event day and the day after", () => {
    expect(linkPhase("2027-01-10", "2027-01-09")).toBe("early");
    expect(linkPhase("2027-01-10", "2027-01-10")).toBe("open");
    expect(linkPhase("2027-01-10", "2027-01-11")).toBe("open");
    expect(linkPhase("2027-01-10", "2027-01-12")).toBe("over");
    // Over the turn of the year.
    expect(linkPhase("2026-12-31", "2027-01-01")).toBe("open");
  });
});

describe("linkWorks", () => {
  const works = (extra: Partial<LinkCheckInput> & { enabled?: boolean }) => linkWorks({ ...ready, enabled: true, ...extra });

  it("agrees with the staff check on every condition of the database", () => {
    expect(works({})).toBe(true);
    expect(works({ enabled: false })).toBe(false);
    const refused: Partial<LinkCheckInput>[] = [
      { archived: true },
      { competitionStatus: null },
      { competitionStatus: "published" },
      { eventStatus: "draft" },
      { eventStatus: "cancelled" },
      { playerScoring: false },
      { today: "2027-01-09" },
      { today: "2027-01-12" },
    ];
    for (const change of refused) {
      expect([works(change), linkReadiness({ ...ready, ...change }).working]).toEqual([false, false]);
    }
  });
});

describe("linkReadiness", () => {
  it("finds nothing wrong on the day with everything set", () => {
    expect(linkReadiness(ready)).toEqual({ phase: "open", problems: [], working: true });
    expect(linkReadiness({ ...ready, today: "2027-01-09" })).toMatchObject({ phase: "early", problems: [], working: false });
  });

  it("names each thing the database would refuse", () => {
    expect(ids({ competitionStatus: null })).toEqual(["no-rules"]);
    expect(ids({ competitionStatus: "setup" })).toEqual(["rules-not-started"]);
    expect(ids({ competitionStatus: "published" })).toEqual(["published"]);
    expect(ids({ playerScoring: false })).toEqual(["group-scoring-off"]);
    expect(ids({ eventStatus: "draft" })).toEqual(["event-draft"]);
    expect(ids({ eventStatus: "cancelled" })).toEqual(["event-closed"]);
    expect(ids({ archived: true })).toEqual(["event-closed"]);
    expect(ids({ groups: 0 })).toEqual(["no-groups"]);
    expect(ids({ today: "2027-01-12" })).toEqual(["over"]);
  });

  it("only warns about single groups", () => {
    const some = linkReadiness({ ...ready, linksMissing: 2, linksOff: 1, playersWithoutGroup: 3, playersWithoutPhone: ["บุญมี พ."] });
    expect(some.problems.map((problem) => problem.id)).toEqual(["links-missing", "links-off", "players-without-group", "players-without-phone"]);
    expect(some.working).toBe(true);
    expect(linkReadiness({ ...ready, linksMissing: 9 }).working).toBe(false);
  });
});
