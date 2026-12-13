import { describe, expect, it } from "vitest";
import { csvCell, minorToDecimal, toCsv } from "./csv";

describe("csv export", () => {
  it("quotes, escapes and neutralises formulas", () => {
    expect(csvCell('Say "hi", ok')).toBe('"Say ""hi"", ok"');
    expect(csvCell("=HYPERLINK(\"x\")")).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell("+91 call")).toBe("'+91 call");
    expect(csvCell(-5)).toBe("-5");
    expect(toCsv(["a", "b"], [[1, null]])).toBe("a,b\r\n1,\r\n");
  });
  it("writes exact decimals from paise", () => {
    expect(minorToDecimal(123456)).toBe("1234.56");
    expect(minorToDecimal(5)).toBe("0.05");
    expect(minorToDecimal(-100)).toBe("-1.00");
  });
});
