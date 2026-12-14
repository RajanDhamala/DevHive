import assert from "node:assert/strict";
import test from "node:test";
import { planSummary, removeStep } from "../src/projects/plan.ts";

const step = {
  title: "Create app", description: "Scaffold", milestone: "Setup", acceptance: "Build passes",
  proposedCommit: "feat: scaffold", priority: "MEDIUM" as const, dependsOn: [],
};

test("summary counts milestones and proposed commits separately", () => {
  assert.equal(planSummary([step]), "1 milestone · 1 task · 1 proposed commit");
  assert.equal(planSummary([step, step, { ...step, milestone: "Tests" }]), "2 milestones · 3 tasks · 3 proposed commits");
});

test("removing an independent task renumbers later prerequisites without mutating the draft", () => {
  const original = [step, step, { ...step, dependsOn: [1] }, { ...step, dependsOn: [1, 3] }];
  const next = removeStep(original, 1);
  assert.deepEqual(next.map((item) => item.dependsOn), [[], [1], [1, 2]]);
  assert.deepEqual(original[3].dependsOn, [1, 3]);
});
