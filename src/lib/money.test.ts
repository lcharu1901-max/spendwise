import { describe, expect, it } from "vitest";
import { allocate, amountInputSchema, formatMoney, MoneyParseError, parseToMinor, sumMinor } from "./money";

describe("parseToMinor", () => {
  it.each([
    ["450", 45000],
    ["450.5", 45050],
    ["0.29", 29],            // 0.29 * 100 = 28.999999999999996 in float maths
    ["1,299.00", 129900],
    ["₹ 1,29,999.99", 12999999],
    ["Rs. 450", 45000],
    ["INR 450.10", 45010],
    ["450.000", 45000],
    ["1,234.56 Dr", 123456],
  ])("%s -> %i paise", (input, expected) => {
    expect(parseToMinor(input).minor).toBe(expected);
    expect(parseToMinor(input).negative).toBe(false);
  });

  it("detects negatives and statement credits", () => {
    expect(parseToMinor("-450")).toEqual({ minor: 45000, negative: true });
    expect(parseToMinor("-₹450")).toEqual({ minor: 45000, negative: true });
    expect(parseToMinor("(1,000.00)")).toEqual({ minor: 100000, negative: true });
    expect(parseToMinor("1,000.00 Cr")).toEqual({ minor: 100000, negative: true });
  });

  it("parses JS numbers without float drift", () => {
    expect(parseToMinor(0.1 + 0.2).minor).toBe(30); // 0.30000000000000004
    expect(parseToMinor(19.99).minor).toBe(1999);
  });

  it("rejects sub-paise precision and junk instead of rounding", () => {
    expect(() => parseToMinor("10.005")).toThrow(MoneyParseError);
    expect(() => parseToMinor("abc")).toThrow(MoneyParseError);
    expect(() => parseToMinor("1.2.3")).toThrow(MoneyParseError);
    expect(() => parseToMinor("")).toThrow(MoneyParseError);
  });
});

describe("amountInputSchema", () => {
  it("accepts positive amounts and rejects zero/negative", () => {
    expect(amountInputSchema.parse("1,299.50")).toBe(129950);
    expect(amountInputSchema.safeParse("0").success).toBe(false);
    expect(amountInputSchema.safeParse("-5").success).toBe(false);
  });
});

describe("formatMoney", () => {
  it("uses Indian digit grouping", () => {
    expect(formatMoney(12999999)).toBe("₹1,29,999.99");
    expect(formatMoney(45000)).toBe("₹450");
    expect(formatMoney(45000, "INR", { decimals: true })).toBe("₹450.00");
    expect(formatMoney(-45000)).toBe("−₹450");
    expect(formatMoney(45000, "INR", { signed: true })).toBe("+₹450");
  });
});

describe("integer arithmetic", () => {
  it("sums exactly", () => {
    expect(sumMinor([10, 20, 29])).toBe(59);
    expect(() => sumMinor([1.5])).toThrow();
  });

  it("allocate always reconciles to the total", () => {
    const parts = allocate(100, [1, 1, 1]);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(100);
    expect(parts).toEqual([34, 33, 33]);
    expect(allocate(0, [1, 2])).toEqual([0, 0]);
  });
});
