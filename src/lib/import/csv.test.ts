import { describe, expect, it } from "vitest";
import { detectDateOrder, detectMapping, extractRows, parseStatementDate, readCsv } from "./csv";

// Shapes modelled on common Indian bank / card statement exports (values are made up).
const BANK = `Account Statement
Account No: XXXXXXXX1234,,,,,,
,,,,,,
Date,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance
01/12/26,UPI-SWIGGY-swiggy@ybl-YESB0000001-412345678901,412345678901,01/12/26,450.00,,"1,20,000.00"
02/12/26,UPI-SALARY CREDIT ACME,000000000000,02/12/26,,"85,000.00","2,05,000.00"
13/12/26,POS 4321XXXX1234 AMAZON PAY,0000,13/12/26,"1,299.00",,"2,03,701.00"
13/12/26,POS 4321XXXX1234 AMAZON PAY,0000,13/12/26,"1,299.00",,"2,02,402.00"
14/12/26,REFUND AMAZON PAY,0000,14/12/26,,"1,299.00","2,03,701.00"
31/02/26,BROKEN ROW,,,10.00,,
Closing Balance,,,,,,"2,03,701.00"`;

const CARD = `Transaction Date,Transaction Details,Amount (INR),Dr/Cr
2026-12-05 19:42:10,NETFLIX.COM,649.00,Dr
2026-12-06 08:15:00,UBER INDIA,312.50,Dr
2026-12-07 10:00:00,PAYMENT RECEIVED THANK YOU,"5,000.00",Cr`;

describe("readCsv + detectMapping", () => {
  it("skips statement preamble and finds the header row", () => {
    const f = readCsv(BANK);
    expect(f.headerRowIndex).toBe(2); // blank ",,,," lines are dropped by the parser
    expect(f.rows).toHaveLength(6); // closing balance row dropped
    expect(detectMapping(f.headers)).toEqual({ date: 0, description: 1, reference: 2, debit: 4, credit: 5 });
  });
  it("maps single amount + Dr/Cr columns", () => {
    expect(detectMapping(readCsv(CARD).headers)).toEqual({ date: 0, description: 1, amount: 2, drcr: 3 });
  });
});

describe("dates", () => {
  it("defaults to day-first and detects the order from the data", () => {
    expect(detectDateOrder(["01/12/26", "13/12/26"])).toBe("dmy");
    expect(detectDateOrder(["12/01/2026", "12/13/2026"])).toBe("mdy");
    expect(detectDateOrder(["2026-12-05"])).toBe("ymd");
    expect(detectDateOrder(["05/06/2026"])).toBe("dmy"); // ambiguous -> India default
  });
  it.each([
    ["13/12/26", "dmy", "2026-12-13", null],
    ["12/13/2026", "mdy", "2026-12-13", null],
    ["13.12.2026", "dmy", "2026-12-13", null],
    ["2026-12-05 19:42:10", "ymd", "2026-12-05", "19:42"],
    ["12 Dec 2026", "dmy", "2026-12-12", null],
    ["12-Sept-26", "dmy", "2026-09-12", null],
    ["Dec 12, 2026 7:05 PM", "dmy", "2026-12-12", "19:05"],
  ] as const)("%s (%s) -> %s %s", (v, order, date, time) => {
    expect(parseStatementDate(v, order)).toEqual({ date, time });
  });
  it("rejects impossible dates", () => {
    expect(parseStatementDate("31/02/26", "dmy")).toBeNull();
    expect(parseStatementDate("hello", "dmy")).toBeNull();
  });
});

describe("extractRows", () => {
  const f = readCsv(BANK);
  const { rows, errors } = extractRows(f, detectMapping(f.headers), "dmy");

  it("separates debits from credits with exact paise", () => {
    expect(rows.map((r) => [r.date, r.amountPaise, r.direction])).toEqual([
      ["2026-12-01", 45000, "debit"],
      ["2026-12-02", 8500000, "credit"],
      ["2026-12-13", 129900, "debit"],
      ["2026-12-13", 129900, "debit"],
      ["2026-12-14", 129900, "credit"],
    ]);
  });

  it("reports bad rows instead of guessing", () => {
    expect(errors).toEqual([expect.objectContaining({ index: 5, message: expect.stringContaining("Unrecognised date") })]);
  });

  it("identical rows in one file are kept but hash differently; re-import hashes are identical", () => {
    expect(rows[2]!.hash).not.toBe(rows[3]!.hash);
    const again = extractRows(readCsv(BANK), detectMapping(f.headers), "dmy").rows;
    expect(again.map((r) => r.hash)).toEqual(rows.map((r) => r.hash));
  });

  it("handles Dr/Cr flags and embedded times", () => {
    const c = readCsv(CARD);
    const r = extractRows(c, detectMapping(c.headers), "ymd").rows;
    expect(r.map((x) => [x.time, x.amountPaise, x.direction])).toEqual([["19:42", 64900, "debit"], ["08:15", 31250, "debit"], ["10:00", 500000, "credit"]]);
  });
});
