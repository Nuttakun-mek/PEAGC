import { beforeEach, describe, expect, it, vi } from "vitest";

import { testRest } from "@/lib/supabase/test-rest";

vi.mock("server-only", () => ({}));
const fake = vi.hoisted(() => ({ client: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => fake.client }));
// Every action ends by going to a page: thrown here, so the test can read which one.
vi.mock("@/lib/navigation", () => ({
  redirectAfterAction: (path: string) => {
    throw path;
  },
}));

const { archiveMember, resolveDataRequest } = await import("./actions");

type Check = "event_registrations" | "lesson_bookings";

/** Staff of a club, one member and their open request; `counts` and `failing` decide what the two checks answer. */
function setup({ counts = {}, failing = {} }: { counts?: Partial<Record<Check, number>>; failing?: Partial<Record<Check, number>> } = {}) {
  const { client, writes } = testRest(({ method, query, table }) => {
    if (table === "user_roles") return { rows: [{ club_id: "club-1", role_key: "club_admin" }] };
    if (table === "member_data_requests" && method === "GET") return { rows: [{ id: "request-1", member_id: "member-1", status: "open" }] };
    if (table === "lesson_bookings" || table === "event_registrations") return failing[table] ? { status: failing[table] } : { count: counts[table] ?? 0 };
    // "Are they an instructor?" is the question with a member type in it: no.
    if (table === "members" && !query.get("select")?.includes("member_types")) return { rows: [{ id: "member-1", status: "active" }] };
  });
  vi.spyOn(client.auth, "getUser").mockResolvedValue({ data: { user: { id: "staff-1" } }, error: null } as never);
  fake.client = client;
  return writes;
}

/** Where the action sends staff afterwards. */
async function answerOf(action: (form: FormData) => Promise<unknown>, fields: Record<string, string>) {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  const path = await action(form).then(() => "no answer", (thrown: unknown) => String(thrown));
  const query = new URL(path, "http://app.test").searchParams;
  return { member: query.get("member"), status: query.get("status") };
}

const ways: { action: (form: FormData) => Promise<unknown>; done: string; fields: Record<string, string>; name: string }[] = [
  { action: resolveDataRequest, done: "data-request-archived", fields: { decision: "archive", requestId: "request-1" }, name: "a PDPA request" },
  { action: archiveMember, done: "member-archived", fields: { memberId: "member-1" }, name: "archiving by hand" },
];

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe.each(ways)("$name", ({ action, done, fields }) => {
  it("archives a member with nothing ahead", async () => {
    const writes = setup();
    expect((await answerOf(action, fields)).status).toBe(done);
    expect(writes).toContainEqual({ body: expect.objectContaining({ status: "archived" }), request: "PATCH members" });
  });

  it.each(["lesson_bookings", "event_registrations"] as const)("stops while %s has something ahead", async (table) => {
    const writes = setup({ counts: { [table]: 1 } });
    expect(await answerOf(action, fields)).toEqual({ member: "member-1", status: "member-archive-blocked" });
    expect(writes).toEqual([]);
  });

  // 404 is the one failure the library reports without an error: only the number is missing.
  it.each([
    ["lesson_bookings", 500],
    ["event_registrations", 500],
    ["lesson_bookings", 404],
    ["event_registrations", 404],
  ] as const)("does not take a failed count of %s (%i) for a zero", async (table, status) => {
    const writes = setup({ failing: { [table]: status } });
    expect(await answerOf(action, fields)).toEqual({ member: "member-1", status: "archive-failed" });
    // Nothing saved: the member stays, the request stays open.
    expect(writes).toEqual([]);
  });
});
