import { describe, expect, it } from "vitest";
import { instantToLocalParts, isTooFarInFuture, localDateTimeToInstant, tagsSchema, transactionFormSchema } from "./schema";

const base = { date: "2026-12-12", time: "19:30", description: "Swiggy dinner", amount: "450.50" };

describe("transactionFormSchema", () => {
  it("parses a minimal form into typed values with paise", () => {
    const r = transactionFormSchema.parse({ ...base, categoryId: "", merchantId: "none", tags: " Food, #weekend ,food " });
    expect(r).toMatchObject({ amount: 45050, kind: "expense", status: "completed", categoryId: null, merchantId: null, tags: ["food", "weekend"], isExcluded: false });
  });
  it("defaults the time and reads checkboxes", () => {
    expect(transactionFormSchema.parse({ ...base, time: "", isExcluded: "on" })).toMatchObject({ time: "12:00", isExcluded: true });
  });
  it("rejects bad amounts, ids and tags", () => {
    expect(transactionFormSchema.safeParse({ ...base, amount: "0" }).success).toBe(false);
    expect(transactionFormSchema.safeParse({ ...base, amount: "12.345" }).success).toBe(false);
    expect(transactionFormSchema.safeParse({ ...base, categoryId: "not-a-uuid" }).success).toBe(false);
    expect(transactionFormSchema.safeParse({ ...base, kind: "income" }).success).toBe(false); // expense-only app
    expect(tagsSchema.safeParse("<script>").success).toBe(false);
  });
});

describe("local date/time conversion", () => {
  it("interprets the form in the user's timezone", () => {
    expect(localDateTimeToInstant("2026-12-12", "19:30", "Asia/Kolkata").toISOString()).toBe("2026-12-12T14:00:00.000Z");
    expect(instantToLocalParts(new Date("2026-12-12T14:00:00Z"), "Asia/Kolkata")).toEqual({ date: "2026-12-12", time: "19:30" });
    expect(() => localDateTimeToInstant("2026-02-30", "10:00", "Asia/Kolkata")).toThrow();
  });
  it("rejects dates far in the future", () => {
    const now = new Date("2026-12-12T12:00:00Z");
    expect(isTooFarInFuture(new Date("2026-12-13T10:00:00Z"), now)).toBe(false);
    expect(isTooFarInFuture(new Date("2026-12-15T10:00:00Z"), now)).toBe(true);
  });
});
