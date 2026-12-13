import { describe, expect, it } from "vitest";
import { goalProgress, measuredReductions } from "./progress";

describe("goals", () => {
  it("measured reductions are never negative", () => {
    expect(measuredReductions(1000000, [{ month: "2026-10-01", net: 800000 }, { month: "2026-11-01", net: 1200000 }]).map((m) => m.reduction)).toEqual([200000, 0]);
  });
  it("computes pace, estimate and required monthly amount", () => {
    const p = goalProgress(5000000, 1000000, "2026-10-03", "2026-12-12", "2027-05-31");
    expect(p).toMatchObject({ remaining: 4000000, monthlyPace: 500000, estimatedCompletion: "2027-08-01", neededPerMonth: Math.ceil(4000000 / 6), achieved: false });
    expect(p.ratio).toBeCloseTo(0.2);
  });
  it("handles new, achieved and overdue goals", () => {
    expect(goalProgress(100000, 0, "2026-12-01", "2026-12-12", null)).toMatchObject({ monthlyPace: null, estimatedCompletion: null, neededPerMonth: null });
    expect(goalProgress(100000, 150000, "2026-10-01", "2026-12-12", "2027-01-31")).toMatchObject({ achieved: true, remaining: 0, neededPerMonth: null });
    expect(goalProgress(100000, 10000, "2026-01-01", "2026-12-12", "2026-11-30").neededPerMonth).toBeNull();
  });
});
