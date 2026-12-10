import assert from "node:assert/strict";
import test from "node:test";
import { contributionDates } from "../src/github/contributions.js";

test("GitHub's daily query stays in the browser's calendar date", () => {
  const now = new Date("2026-12-10T08:19:10Z");
  const { date, dayStart, dayEnd, from } = contributionDates(now, "Asia/Kathmandu", "year");
  assert.equal(date, "2026-12-10");
  assert.equal(dayStart, "2026-12-10T00:00:00Z");
  assert.equal(dayEnd, "2026-12-10T23:59:59Z");
  assert.equal(from, "2025-12-11T00:00:00.000Z");
});

test("zone-specific dates pick the correct bucket on either side of UTC midnight", () => {
  assert.equal(
    contributionDates(new Date("2026-12-09T20:00:00Z"), "Asia/Kathmandu", "quarter").date,
    "2026-12-10",
  );
  assert.equal(
    contributionDates(new Date("2026-12-10T02:00:00Z"), "America/Los_Angeles", "quarter").date,
    "2026-12-09",
  );
});
