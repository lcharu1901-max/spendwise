import { describe, expect, it } from "vitest";
import { toLocalISODate } from "@/lib/time/periods";
import { resolveFilter } from "./filters";

const ctx = { timezone: "Asia/Kolkata", now: new Date("2026-12-12T12:00:00Z") };

describe("resolveFilter", () => {
  it("defaults to this month", () => {
    const f = resolveFilter({}, ctx);
    expect(f.period).toBe("this_month");
    expect(f.range.end).toEqual(ctx.now);
  });
  it("ignores junk values", () => {
    expect(resolveFilter({ period: "drop table" }, ctx).period).toBe("this_month");
  });
  it("accepts a custom range and clips it at now", () => {
    const f = resolveFilter({ period: "custom", from: "2026-11-20", to: "2026-12-31" }, ctx);
    expect(f.period).toBe("custom");
    expect(toLocalISODate(f.range.start, ctx.timezone)).toBe("2026-11-20");
    expect(f.range.end).toEqual(ctx.now);
    expect(f.label).toBe("20 Nov 2026 – 31 Dec 2026");
  });
  it("rejects reversed, future, invalid and oversized ranges with a message", () => {
    expect(resolveFilter({ period: "custom", from: "2026-12-10", to: "2026-12-01" }, ctx).error).toBeTruthy();
    expect(resolveFilter({ period: "custom", from: "2027-01-10", to: "2027-01-12" }, ctx).error).toBeTruthy();
    expect(resolveFilter({ period: "custom", from: "2026-02-30", to: "2026-03-02" }, ctx).error).toBeTruthy();
    expect(resolveFilter({ period: "custom", from: "2020-01-01", to: "2026-01-01" }, ctx).error).toBeTruthy();
    expect(resolveFilter({ period: "custom" }, ctx).error).toBeTruthy();
  });
});
