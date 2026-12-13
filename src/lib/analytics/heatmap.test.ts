import { describe, expect, it } from "vitest";
import { heatmap } from "./heatmap";
import type { SpendTxn } from "./summary";

const c = { timezone: "Asia/Kolkata", now: new Date("2026-12-10T12:00:00Z"), weekStartsOn: 1 as const };
let n = 0;
const tx = (iso: string, amt: number): SpendTxn => ({ id: String(n++), occurredAt: new Date(iso), amountPaise: amt, kind: "expense", status: "completed", isExcluded: false, categoryId: null, merchantId: null });

describe("heatmap", () => {
  it("lays out week columns of 7 days starting Monday, marks the future, and buckets by quantile", () => {
    const h = heatmap([tx("2026-12-07T06:00:00Z", 10000), tx("2026-12-08T06:00:00Z", 20000), tx("2026-12-09T06:00:00Z", 30000), tx("2026-12-10T06:00:00Z", 2500000)], c, 4);
    expect(h.weeks).toHaveLength(4);
    expect(h.weeks.every((w) => w.length === 7)).toBe(true);
    const last = h.weeks.at(-1)!;
    expect(last[0]!.date).toBe("2026-12-07");
    expect(last.map((d) => d.level)).toEqual([1, 2, 3, 4, 0, 0, 0]);
    expect(last[4]!.future).toBe(true);
    expect(h.max).toBe(2500000);
  });
});
