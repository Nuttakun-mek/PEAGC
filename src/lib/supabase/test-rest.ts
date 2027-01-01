// For tests only: the real Supabase client, with the test giving the server's answers. What the library
// makes of a failed request is then the real thing (a count is asked for without a body, so when it
// fails there is no message, and for a 404 not even an error).

import { createClient } from "@supabase/supabase-js";

type TestRequest = { method: string; query: URLSearchParams; /** or "rpc/name" */ table: string };
type TestAnswer = { count?: number; rows?: unknown[]; status?: number };

/** `answer` is asked about every request; nothing = it worked and there are no rows. */
export function testRest(answer: (request: TestRequest) => TestAnswer | undefined) {
  /** What was sent to be saved, in order. */
  const writes: { body: unknown; request: string }[] = [];
  const client = createClient("http://db.test", "test-key", {
    auth: { autoRefreshToken: false, persistSession: false },
    global: {
      fetch: async (input, init) => {
        const url = new URL(String(input));
        const method = init?.method ?? "GET";
        const table = url.pathname.replace("/rest/v1/", "");
        const { count, rows = [], status = 200 } = answer({ method, query: url.searchParams, table }) ?? {};
        if (["DELETE", "PATCH", "POST"].includes(method) && !table.startsWith("rpc/")) {
          writes.push({ body: init?.body ? JSON.parse(String(init.body)) : null, request: `${method} ${table}` });
        }
        const body = JSON.stringify(status < 400 ? rows : { code: "XX000", message: "test failure" });
        return new Response(method === "HEAD" ? null : body, { headers: count === undefined ? {} : { "content-range": `*/${count}` }, status });
      },
    },
  });
  return { client, writes };
}
