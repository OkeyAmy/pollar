import { describe, expect, it } from "vitest";
import { toStellarAmount, toStellarStroops } from "./index";

describe("toStellarStroops & toStellarAmount", () => {
  it("converts USDC and XLM with 7-decimal stroops", () => {
    expect(toStellarStroops("2.50", "USDC")).toBe("25000000");
    expect(toStellarStroops("0.05", "USDC")).toBe("500000");
    expect(toStellarStroops("25", "XLM")).toBe("250000000");
    expect(toStellarAmount("2.50", "USDC")).toBe("2.5");
    expect(toStellarAmount("25.0000000", "XLM")).toBe("25");
  });

  it("does not lose precision on large amounts", () => {
    expect(toStellarStroops("123456789.1234567", "USDC")).toBe("1234567891234567");
    expect(toStellarAmount("123456789.1234567", "USDC")).toBe("123456789.1234567");
  });

  it("keeps every digit past Number.MAX_SAFE_INTEGER (float detector)", () => {
    expect(toStellarStroops("900719925.4740993", "USDC")).toBe("9007199254740993");
  });

  it("rejects more precision than 7 decimals", () => {
    expect(() => toStellarStroops("0.00000001", "USDC")).toThrow(/7|decimal/i);
    expect(() => toStellarAmount("0.00000001", "XLM")).toThrow(/7|decimal/i);
  });

  it("rejects non-numeric amounts", () => {
    for (const amount of ["", " ", "1,5", "1e6", "NaN", "-2"]) {
      expect(() => toStellarStroops(amount as never, "USDC")).toThrow();
    }
  });
});
