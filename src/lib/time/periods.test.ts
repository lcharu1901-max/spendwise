import { describe, expect, it } from "vitest";
import {
  customRange, elapsedDays, isoToWeekStartsOn, lastCompleteWeeks, localDayCount, monthComparison,
  monthRange, parseLocalDate, percentChange, presetRange, toLocalISODate, weekComparison, weekRange,
} from "./periods";

const IST = "Asia/Kolkata";
// Saturday 12 Dec 2026, 18:30 IST
const now = new Date("2026-12-12T13:00:00Z");
const c = { timezone: IST, now };

describe("calendar periods in the user's timezone", () => {
  it("week runs Monday 00:00 to next Monday 00:00 IST", () => {
    const w = weekRange(c);
    expect(w.start.toISOString()).toBe("2026-12-06T18:30:00.000Z"); // Mon 7 Dec 00:00 IST
    expect(w.end.toISOString()).toBe("2026-12-13T18:30:00.000Z");
  });

  it("respects a different timezone than the server", () => {
    // 13:00Z on 12 Dec is still 12 Dec in New York, early morning
    const ny = monthRange({ timezone: "America/New_York", now: new Date("2026-12-01T03:00:00Z") });
    // ...but 03:00Z on 1 Dec is 30 Nov 22:00 in New York -> November
    expect(toLocalISODate(ny.start, "America/New_York")).toBe("2026-11-01");
  });

  it("supports Sunday week start", () => {
    const w = weekRange({ ...c, weekStartsOn: isoToWeekStartsOn(7) });
    expect(toLocalISODate(w.start, IST)).toBe("2026-12-06");
  });

  it("presets", () => {
    expect(toLocalISODate(presetRange("last_month", c).start, IST)).toBe("2026-11-01");
    expect(presetRange("this_month", c).end).toEqual(now);
    expect(toLocalISODate(presetRange("last_3_months", c).start, IST)).toBe("2026-10-01");
  });

  it("custom ranges are inclusive of the end date", () => {
    const r = customRange(c, "2026-12-01", "2026-12-03");
    expect(localDayCount(r, IST)).toBe(3);
    expect(() => customRange(c, "2026-12-05", "2026-12-01")).toThrow();
    expect(() => parseLocalDate("2026-02-30", IST)).toThrow();
  });
});

describe("equivalent elapsed comparisons", () => {
  it("week-to-date compares against the same slice of last week", () => {
    const w = weekComparison(c);
    expect(w.isPartial).toBe(true);
    expect(w.current.end).toEqual(now);
    // Previous ends exactly one week earlier: Sat 5 Dec 18:30 IST
    expect(w.previous.end.toISOString()).toBe("2026-12-05T13:00:00.000Z");
    expect(w.current.end.getTime() - w.current.start.getTime())
      .toBe(w.previous.end.getTime() - w.previous.start.getTime());
  });

  it("completed week compares full weeks", () => {
    const w = weekComparison(c, -1);
    expect(w.isPartial).toBe(false);
    expect(w.previous).toEqual(weekRange(c, -2));
  });

  it("month-to-date: 12 Dec 18:30 vs 12 Nov 18:30", () => {
    const m = monthComparison(c);
    expect(m.isPartial).toBe(true);
    expect(m.clamped).toBe(false);
    expect(m.previous.end.toISOString()).toBe("2026-11-12T13:00:00.000Z");
  });

  it("clamps when the previous month is shorter (30 March vs February)", () => {
    const m = monthComparison({ timezone: IST, now: new Date("2027-03-30T06:30:00Z") });
    expect(m.clamped).toBe(true);
    expect(toLocalISODate(m.previous.start, IST)).toBe("2027-02-01");
    expect(m.previous.end).toEqual(monthRange({ timezone: IST, now: new Date("2027-02-10T00:00:00Z") }).end);
  });

  it("handles DST: elapsed slice keeps wall-clock time in New York", () => {
    // Wed 4 Nov 2026 12:00 EST; previous week Wed 28 Oct 12:00 EDT
    const w = weekComparison({ timezone: "America/New_York", now: new Date("2026-11-04T17:00:00Z") });
    expect(w.previous.end.toISOString()).toBe("2026-10-28T16:00:00.000Z");
  });

  it("last four complete weeks are contiguous and exclude the current week", () => {
    const weeks = lastCompleteWeeks(c, 4);
    expect(weeks).toHaveLength(4);
    expect(weeks[3]!.end).toEqual(weekRange(c).start);
    for (let i = 1; i < 4; i++) expect(weeks[i]!.start).toEqual(weeks[i - 1]!.end);
  });
});

describe("day counting", () => {
  it("counts partial days and elapsed fractions", () => {
    const mtd = presetRange("this_month", c);
    expect(localDayCount(mtd, IST)).toBe(12);
    expect(elapsedDays(mtd, IST)).toBeCloseTo(11 + 18.5 / 24, 6);
  });
});

describe("percentChange", () => {
  it("is null when the previous period had no spending", () => {
    expect(percentChange(0, 500)).toBeNull();
    expect(percentChange(1000, 1280)).toBeCloseTo(28);
    expect(percentChange(1000, 750)).toBeCloseTo(-25);
  });
});
