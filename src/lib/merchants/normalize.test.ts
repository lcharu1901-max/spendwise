import { describe, expect, it } from "vitest";
import {
  cleanDescription, detectPaymentType, fallbackMerchantName, matchAlias, matchPlatform, PLATFORM_RULES,
  resolveMerchant, slugify, type AliasRule,
} from "./normalize";

describe("matchPlatform: real-world description formats", () => {
  it.each([
    ["UPI/DR/412345678901/SWIGGY LIMITED/YESB/swiggy@ybl/Payment", "Swiggy"],
    ["SWIGGY INSTAMART BANGALORE", "Swiggy Instamart"],
    ["POS 4321XXXXXXXX1234 SWIGGY*ORDER", "Swiggy"],
    ["Zomato Online Order", "Zomato"],
    ["AMAZON PAY INDIA PRIVATE LIMITED", "Amazon"],
    ["AMZN Mktp IN", "Amazon"],
    ["Amazon Prime Video membership", "Amazon Prime"],
    ["FLIPKART INTERNET PVT LTD", "Flipkart"],
    ["NETFLIX.COM 866-579-7172", "Netflix"],
    ["Spotify India", "Spotify"],
    ["UBER INDIA SYSTEMS PVT", "Uber"],
    ["UPI/DR/123456789012/OLA CABS/HDFC/olacabs@hdfcbank", "Ola"],
    ["BLINKIT COMMERCE PVT", "Blinkit"],
    ["IRCTC E-TICKETING", "IRCTC"],
    ["IOCL PETROL PUMP", "Indian Oil"],
    ["Airtel Postpaid bill", "Airtel"],
    ["JioMart grocery", "JioMart"],
  ])("%s -> %s", (raw, name) => {
    expect(matchPlatform(raw)?.name).toBe(name);
  });

  it("does not match platform names hidden inside other words", () => {
    expect(matchPlatform("COCA COLA BEVERAGES")?.name).toBeUndefined(); // "ola"
    expect(matchPlatform("Olay skin cream")?.name).toBeUndefined();
    expect(matchPlatform("Shellfish restaurant")).toBeNull(); // "shell"
    expect(matchPlatform("Hubert's bakery")).toBeNull(); // "uber"
  });

  it("every rule has a valid regex and unique slug", () => {
    const slugs = PLATFORM_RULES.map((r) => r.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const r of PLATFORM_RULES) for (const p of r.patterns) expect(() => new RegExp(p, "i")).not.toThrow();
  });
});

describe("user aliases override built-in rules", () => {
  const aliases: AliasRule[] = [
    { merchantId: "m-local-cafe", pattern: "brewhouse", matchType: "contains", priority: 100 },
    { merchantId: "m-my-swiggy", pattern: "swiggy", matchType: "contains", priority: 50 },
    { merchantId: "m-bad", pattern: "([", matchType: "regex", priority: 1 },
    { merchantId: "m-exact", pattern: "rent", matchType: "exact", priority: 100 },
  ];
  it("matches by priority and ignores invalid regex", () => {
    expect(matchAlias("UPI/DR/1234567/SWIGGY/YESB", aliases)).toBe("m-my-swiggy");
    expect(matchAlias("The Brewhouse Indiranagar", aliases)).toBe("m-local-cafe");
    expect(matchAlias("RENT", aliases)).toBe("m-exact");
    expect(matchAlias("rent for december", aliases)).toBeNull();
  });
  it("resolveMerchant prefers alias, then platform, then fallback", () => {
    expect(resolveMerchant("SWIGGY ORDER", aliases)).toEqual({ kind: "alias", merchantId: "m-my-swiggy" });
    expect(resolveMerchant("ZOMATO", aliases)).toMatchObject({ kind: "platform", name: "Zomato", category: "food-delivery" });
    expect(resolveMerchant("UPI/DR/412345678901/SRI LAKSHMI STORES/SBIN/lakshmi@oksbi/groceries")).toMatchObject({ kind: "fallback", name: "Sri Lakshmi Stores Groceries", slug: "sri-lakshmi-stores-groceries" });
    expect(resolveMerchant("   ")).toEqual({ kind: "none" });
    expect(resolveMerchant("UPI/DR/412345678901/YESB")).toEqual({ kind: "none" });
  });
});

describe("cleaning", () => {
  it("removes rails, references, bank codes, VPAs and suffixes", () => {
    expect(cleanDescription("UPI/DR/412345678901/SHARMA GENERAL STORE/HDFC/sharma@okhdfcbank/Payment"))
      .toBe("SHARMA GENERAL STORE");
    expect(cleanDescription("NEFT-HDFC0001234-ACME SOLUTIONS PVT LTD")).toBe("ACME SOLUTIONS");
    expect(fallbackMerchantName("POS 4321XXXXXXXX1234 CHAI POINT KORAMANGALA")).toBe("Chai Point Koramangala");
    expect(fallbackMerchantName("123456789")).toBeNull();
  });
  it("slugifies safely", () => {
    expect(slugify("Domino's Pizza & Co.")).toBe("domino-s-pizza-and-co");
    expect(slugify("Café Noir")).toBe("cafe-noir");
    expect(slugify("!!!")).toBe("merchant");
  });
});

describe("detectPaymentType", () => {
  it("hints the rail", () => {
    expect(detectPaymentType("UPI/DR/1234/SWIGGY")).toBe("upi");
    expect(detectPaymentType("paid to merchant@okaxis")).toBe("upi");
    expect(detectPaymentType("POS 4321XXXX1234 STARBUCKS")).toBe("debit_card");
    expect(detectPaymentType("NEFT-HDFC000-RENT")).toBe("net_banking");
    expect(detectPaymentType("Cash")).toBeNull();
  });
});
