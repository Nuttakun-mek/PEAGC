// Splits the browser tests over the machines on GitHub (.github/workflows/e2e.yml) by the time each
// file takes: the longest first, each to the machine with the least to do so far. Every file goes to
// exactly one machine; a file that has no time in e2e/spec-seconds.json yet counts as an average one.
//   node scripts/e2e-parts.mjs 3 10     the files of machine 3 of 10, as arguments for `playwright test`
//   node scripts/e2e-parts.mjs --check  stops if some number of machines would skip or repeat a file
import fs from "node:fs";

const folder = "e2e/flows";
const files = fs.readdirSync(folder, { recursive: true }).filter((name) => name.endsWith(".spec.ts")).sort();
const seconds = JSON.parse(fs.readFileSync("e2e/spec-seconds.json", "utf8"));
const known = Object.values(seconds);
const average = known.reduce((sum, value) => sum + value, 0) / known.length;
const timeOf = (name) => seconds[name] ?? average;

function split(machines) {
  const parts = Array.from({ length: machines }, () => ({ files: [], seconds: 0 }));
  for (const name of [...files].sort((a, b) => timeOf(b) - timeOf(a) || a.localeCompare(b))) {
    const least = parts.reduce((best, part) => (part.seconds < best.seconds ? part : best));
    least.files.push(name);
    least.seconds += timeOf(name);
  }
  return parts;
}

if (process.argv[2] === "--check") {
  for (let machines = 1; machines <= files.length; machines += 1) {
    const parts = split(machines);
    const all = parts.flatMap((part) => part.files).sort();
    if (parts.some((part) => !part.files.length) || all.join() !== files.join()) {
      throw new Error(`Split over ${machines} machines, some spec file is skipped or run twice`);
    }
  }
  const unknown = files.filter((name) => !(name in seconds));
  console.log(`${files.length} spec files, each on one machine${unknown.length ? `; no time known yet for ${unknown.join(", ")}` : ""}`);
} else {
  const [machine, machines] = process.argv.slice(2).map(Number);
  if (!(machine >= 1 && machine <= machines)) throw new Error("Usage: e2e-parts.mjs <machine> <number of machines>");
  const part = split(machines)[machine - 1];
  // Without a file name Playwright would run everything, so an empty part is an error.
  if (!part.files.length) throw new Error(`Nothing for machine ${machine} of ${machines}: fewer spec files than machines`);
  console.log(part.files.map((name) => `${folder}/${name}`).join(" "));
}
