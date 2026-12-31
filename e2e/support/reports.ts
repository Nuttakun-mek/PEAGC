/**
 * The reports from ten days back to ten days ahead (Bangkok). Without dates the page opens on this
 * year, and on the first days of January a class of last week is not in it.
 */
export function reportsAroundToday() {
  const day = (offset: number) => new Date(Date.now() + 7 * 3_600_000 + offset * 86_400_000).toISOString().slice(0, 10);
  return `/admin/reports?from=${day(-10)}&to=${day(10)}`;
}
