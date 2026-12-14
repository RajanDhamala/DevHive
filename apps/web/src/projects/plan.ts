import type { PlanStep } from "./api";

export function planSummary(steps: PlanStep[]) {
  const milestones = new Set(steps.map((step) => step.milestone)).size;
  const count = steps.length;
  return `${milestones} milestone${milestones === 1 ? "" : "s"} · ${count} task${count === 1 ? "" : "s"} · ${count} proposed commit${count === 1 ? "" : "s"}`;
}

export function removeStep(steps: PlanStep[], index: number) {
  return steps.filter((_, i) => i !== index).map((step) => ({
    ...step,
    dependsOn: step.dependsOn.map((n) => n > index + 1 ? n - 1 : n),
  }));
}
