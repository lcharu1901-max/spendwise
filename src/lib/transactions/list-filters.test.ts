import { describe, expect, it } from "vitest";
import { hasActiveFilters, parseListFilters, toRpcArgs } from "./list-filters";

const ctx = { timezone: "Asia/Kolkata", now: new Date("2026-12-12T12:00:00Z") };
const uuid = "3f1c2b8e-9a4d-4c3e-8f2a-1b2c3d4e5f60";

describe("transaction list filters", () => {
  it("parses valid params and drops junk without failing", () => {
    const f = parseListFilters({ q: " swiggy ", category: uuid, kind: "income", page: "-3", status: ["pending", "x"] });
    expect(f).toMatchObject({ q: "swiggy", category: uuid, kind: undefined, page: 1, status: "pending" });
    expect(hasActiveFilters(f)).toBe(true);
    expect(hasActiveFilters(parseListFilters({}))).toBe(false);
  });
  it("maps dates to local-day instants and 'none' to uncategorised", () => {
    const a = toRpcArgs(parseListFilters({ from: "2026-12-01", to: "2026-12-12", category: "none" }), ctx);
    expect(a.p_from).toBe("2026-11-30T18:30:00.000Z");
    expect(a.p_to).toBe("2026-12-12T18:30:00.000Z");
    expect(a).toMatchObject({ p_uncategorised: true, p_category_ids: null });
  });
  it("ignores a reversed range instead of erroring", () => {
    expect(toRpcArgs(parseListFilters({ from: "2026-12-10", to: "2026-12-01" }), ctx).p_from).toBeNull();
  });
});
