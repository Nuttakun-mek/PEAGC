// For the tests in this folder only: a few tables in memory behind the parts of the Supabase
// client the payment code uses. Rows are returned whole; an embedded row is simply stored in its
// parent, so a change to it shows there too.

import type { SupabaseClient } from "@supabase/supabase-js";

export type TestRow = Record<string, unknown>;
type DbError = { code: string; message: string };

type Options = {
  /** Runs before a row is written, like a trigger or constraint: change the row, or return an error. */
  beforeWrite?: (table: string, row: TestRow, others: TestRow[]) => DbError | void;
};

export function testDb(tables: Record<string, TestRow[]>, { beforeWrite }: Options = {}) {
  let nextId = 1;
  /** "update payment_records", in the order they ran. */
  const writes: string[] = [];
  /** Files in storage. */
  const objects = new Set<string>();
  const rowsOf = (table: string) => (tables[table] ??= []);

  class Query {
    private filters: Array<(row: TestRow) => boolean> = [];
    private action: "delete" | "insert" | "select" | "update" = "select";
    private values: TestRow[] = [];
    private one = false;
    private max = Infinity;
    private newest: string | null = null;
    constructor(private table: string) {}
    select() {
      return this;
    }
    insert(values: TestRow | TestRow[]) {
      this.action = "insert";
      this.values = Array.isArray(values) ? values : [values];
      return this;
    }
    update(values: TestRow) {
      this.action = "update";
      this.values = [values];
      return this;
    }
    delete() {
      this.action = "delete";
      return this;
    }
    eq(column: string, value: unknown) {
      this.filters.push((row) => row[column] === value);
      return this;
    }
    is(column: string, value: unknown) {
      this.filters.push((row) => (row[column] ?? null) === value);
      return this;
    }
    in(column: string, values: readonly unknown[]) {
      this.filters.push((row) => values.includes(row[column]));
      return this;
    }
    order(column: string) {
      this.newest = column;
      return this;
    }
    limit(count: number) {
      this.max = count;
      return this;
    }
    maybeSingle() {
      this.one = true;
      return this;
    }
    single() {
      this.one = true;
      return this;
    }
    private write(row: TestRow, target?: TestRow): DbError | void {
      const next = { ...target, ...row };
      const error = beforeWrite?.(this.table, next, rowsOf(this.table).filter((item) => item !== target));
      if (error) return error;
      if (target) Object.assign(target, next);
    }
    private run() {
      const rows = rowsOf(this.table);
      let found: TestRow[] = [];
      if (this.action === "insert") {
        for (const value of this.values) {
          const row: TestRow = { id: `new-${nextId++}`, ...value };
          const error = beforeWrite?.(this.table, row, rows);
          if (error) return { data: null, error };
          rows.push(row);
          found.push(row);
        }
      } else {
        found = rows.filter((row) => this.filters.every((filter) => filter(row)));
        const column = this.newest;
        if (column) found.sort((a, b) => String(b[column] ?? "").localeCompare(String(a[column] ?? "")));
        found = found.slice(0, this.max);
        if (this.action === "update") {
          for (const row of found) {
            const error = this.write(this.values[0], row);
            if (error) return { data: null, error };
          }
        }
        if (this.action === "delete") tables[this.table] = rows.filter((row) => !found.includes(row));
      }
      if (this.action !== "select") writes.push(`${this.action} ${this.table}`);
      const copies = found.map((row) => structuredClone(row));
      return { data: this.one ? (copies[0] ?? null) : copies, error: null };
    }
    // Awaiting the builder runs the query, like supabase-js.
    then(resolve: (value: { data: unknown; error: unknown }) => unknown, reject?: (reason: unknown) => unknown) {
      return Promise.resolve()
        .then(() => this.run())
        .then(resolve, reject);
    }
  }

  const storage = {
    from: (bucket: string) => ({
      remove: async (paths: string[]) => {
        for (const path of paths) objects.delete(`${bucket}/${path}`);
        return { data: [], error: null };
      },
      upload: async (path: string) => {
        objects.add(`${bucket}/${path}`);
        return { data: { path }, error: null };
      },
    }),
  };

  return { client: { from: (table: string) => new Query(table), storage } as unknown as SupabaseClient, objects, rows: rowsOf, writes };
}
