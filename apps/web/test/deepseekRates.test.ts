import assert from "node:assert/strict";
import test from "node:test";
import { deepSeekPeriod } from "../src/agents/deepseekRates.ts";

function checkPeriod(now: string, peak: boolean, next: string) {
  const period = deepSeekPeriod(Date.parse(now));
  assert.equal(period.peak, peak);
  assert.equal(peak ? period.endsAt : period.startsAt, Date.parse(next));
  assert.equal(period.estimated, false);
}

test("both weekday peak windows include the opening minute and exclude the closing minute", () => {
  checkPeriod("2026-12-14T00:59:59Z", false, "2026-12-14T01:00Z");
  checkPeriod("2026-12-14T01:00Z", true, "2026-12-14T04:00Z");
  checkPeriod("2026-12-14T04:00Z", false, "2026-12-14T06:00Z");
  checkPeriod("2026-12-14T06:00Z", true, "2026-12-14T10:00Z");
  checkPeriod("2026-12-14T10:00Z", false, "2026-12-15T01:00Z");
});

test("Nepal times follow the same UTC windows and skip the weekend", () => {
  checkPeriod("2026-12-11T15:44:59+05:45", true, "2026-12-11T15:45+05:45");
  checkPeriod("2026-12-12T09:00+05:45", false, "2026-12-14T06:45+05:45");
});

test("the preview and the active peak show the same full window and duration", () => {
  for (const [start, end] of [["06:45", "09:45"], ["11:45", "15:45"]]) {
    const startsAt = Date.parse(`2026-12-14T${start}+05:45`);
    const endsAt = Date.parse(`2026-12-14T${end}+05:45`);
    assert.deepEqual(deepSeekPeriod(startsAt - 1), { peak: false, startsAt, endsAt, estimated: false });
    assert.deepEqual(deepSeekPeriod(endsAt - 1), { peak: true, startsAt, endsAt, estimated: false });
  }
});

test("holidays defer the next peak across weekends and year boundaries", () => {
  checkPeriod("2026-10-01T02:00Z", false, "2026-10-08T01:00Z");
  checkPeriod("2026-12-31T12:00Z", false, "2027-01-04T01:00Z");
  checkPeriod("2027-02-05T06:00Z", false, "2027-02-15T01:00Z");
  checkPeriod("2027-06-09T09:00Z", false, "2027-06-10T01:00Z");
});

test("the next transition is marked as estimated beyond the holiday calendar", () => {
  assert.equal(deepSeekPeriod(Date.parse("2027-12-31T12:00Z")).estimated, true);
});
