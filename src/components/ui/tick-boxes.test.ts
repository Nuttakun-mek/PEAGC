import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Tick boxes and radio buttons on a phone: the label around the box is what a thumb hits, so it has to
 * be at least 44px tall. Small ones came back with new pages more than once; this reads the source.
 */

const SRC = path.join(__dirname, "../..");
/** Tall enough: a set height, or padding around at least one line of text. */
const TALL = /\bmin-h-1[12]\b|\bh-11\b|\bsize-11\b|\bp-3\b|\bpy-3\b/;
/** Names of class strings, looked up in the file itself or in the shared file they come from. */
const SHARED = ["components/hh69/admin-ui.tsx"].map((file) => fs.readFileSync(path.join(SRC, file), "utf8")).join("\n");

/** The opening tag that starts at `start` (arrow functions and nested braces inside it are skipped). */
function openingTag(source: string, start: number) {
  let depth = 0;
  for (let at = start; at < source.length; at += 1) {
    if (source[at] === "{") depth += 1;
    else if (source[at] === "}") depth -= 1;
    else if (source[at] === ">" && depth === 0) return source.slice(start, at + 1);
  }
  return source.slice(start);
}

function smallTickBoxes(source: string) {
  return [...source.matchAll(/<input\b/g)].flatMap(({ index }) => {
    if (!/type="(checkbox|radio)"/.test(openingTag(source, index))) return [];
    const line = source.slice(0, index).split("\n").length;
    const label = source.lastIndexOf("<label", index);
    if (label <= source.lastIndexOf("</label>", index)) return [`${line}: no label around the box`];
    const tag = openingTag(source, label);
    const names = [...tag.matchAll(/\b[a-z]\w*\b/gi)].map(([name]) => new RegExp(`const ${name} =\\s*["\`]([^"\`]*)["\`]`).exec(`${source}\n${SHARED}`)?.[1] ?? "");
    return TALL.test([tag, ...names].join(" ")) ? [] : [`${line}: ${tag.replace(/\s+/g, " ").slice(0, 120)}`];
  });
}

describe("tick boxes", () => {
  it("sees a small one", () => {
    expect(smallTickBoxes('<label className="flex items-center gap-2">\n<input name="a" type="checkbox" /> ก</label>')).toHaveLength(1);
    expect(smallTickBoxes('<input name="a" type="radio" />')).toEqual(["1: no label around the box"]);
    expect(smallTickBoxes('<label className="flex min-h-11"><input onChange={(e) => set(e)} type="checkbox" /> ก</label>')).toEqual([]);
  });

  it("have a label at least 44px tall on every page", () => {
    const pages = fs.readdirSync(SRC, { recursive: true }).map(String).filter((file) => file.endsWith(".tsx"));
    const small = pages.flatMap((file) => smallTickBoxes(fs.readFileSync(path.join(SRC, file), "utf8")).map((found) => `${file}:${found}`));
    expect(pages.length).toBeGreaterThan(100);
    expect(small).toEqual([]);
  });
});
