// Direct API prices in USD per million tokens, checked 2026-12-12.
export const pricingUrl = "https://api-docs.deepseek.com/quick_start/pricing/";
export const peakRates = [
  { model: "V4.1 Flash", input: 0.30, cached: 0.006, output: 1.20 },
  { model: "V4 Pro", input: 1.32, cached: 0.044, output: 3.96 },
];
export const peakHoursUtc = [[1, 4], [6, 10]] as const;

// Inclusive Chinese public holiday ranges. Both UTC windows fall on the same date in China.
// https://www.beijing.gov.cn/zhengce/zhengcefagui/202511/t20251104_4258873.html
// https://english.www.gov.cn/policies/latestreleases/202611/06/content_WS6aed74dcc6d00ca5f9a0e22e.html
const holidays = [
  ["2026-01-01", "2026-01-03"],
  ["2026-02-15", "2026-02-23"],
  ["2026-04-04", "2026-04-06"],
  ["2026-05-01", "2026-05-05"],
  ["2026-06-19", "2026-06-21"],
  ["2026-09-25", "2026-09-27"],
  ["2026-10-01", "2026-10-07"],
  ["2027-01-01", "2027-01-03"],
  ["2027-02-05", "2027-02-13"],
  ["2027-04-03", "2027-04-05"],
  ["2027-05-01", "2027-05-05"],
  ["2027-06-09", "2027-06-09"],
  ["2027-09-15", "2027-09-15"],
  ["2027-10-01", "2027-10-07"],
];

const hour = 3_600_000;
const day = 24 * hour;

// Find the active peak window or the next one, including after weekends and holidays.
export function deepSeekPeriod(now: number) {
  for (let midnight = Math.floor(now / day) * day; ; midnight += day) {
    const date = new Date(midnight);
    const weekday = date.getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    const key = date.toISOString().slice(0, 10);
    if (holidays.some(([start, end]) => start <= key && key <= end)) continue;

    const estimated = date.getUTCFullYear() > 2027;
    for (const [start, end] of peakHoursUtc) {
      const startsAt = midnight + start * hour;
      const endsAt = midnight + end * hour;
      if (now < endsAt) return { peak: now >= startsAt, startsAt, endsAt, estimated };
    }
  }
}
