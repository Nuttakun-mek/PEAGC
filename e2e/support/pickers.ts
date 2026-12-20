import type { Locator, Page } from "@playwright/test";

/** Picks "YYYY-MM-DD" in the club's date picker whose label starts with `label`, moving months as needed. */
export async function pickDate(scope: Locator | Page, label: string, date: string) {
  await scope.getByRole("button", { name: new RegExp(`^${label}`) }).click();
  const panel = scope.getByRole("dialog", { name: label });
  const day = panel.locator(`button[data-date="${date}"]`);
  for (let step = 0; step < 12 && !(await day.count()); step += 1) {
    await panel.getByRole("button", { name: "เดือนถัดไป" }).click();
  }
  await day.first().click();
}

/** Picks "HH:MM" in the club's time picker: the hour, then the minutes (which closes it). */
export async function pickTime(scope: Locator | Page, label: string, time: string) {
  const [hour, minute] = time.split(":").map(Number);
  await scope.getByRole("button", { name: new RegExp(`^${label}`) }).click();
  const panel = scope.getByRole("dialog", { name: label });
  await panel.getByRole("button", { exact: true, name: `${hour} นาฬิกา` }).click();
  await panel.getByRole("button", { exact: true, name: `${minute} นาที` }).click();
}
