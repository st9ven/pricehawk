import { describe, expect, it } from "vitest";
import { breakEvenPrice, computeMargin, pctChange } from "../src/margin.js";

describe("computeMargin", () => {
  it("subtracts cost, shipping, fees and ads", () => {
    const m = computeMargin({ sellPrice: 40, supplierCost: 10, shippingCost: 5, feePct: 2.9, feeFixed: 0.3, adCost: 8 });
    expect(m.fees).toBe(1.46);
    expect(m.profit).toBe(15.54);
    expect(m.marginPct).toBe(38.9);
  });

  it("reports losses as negative margin", () => {
    expect(computeMargin({ sellPrice: 10, supplierCost: 9, shippingCost: 3 }).marginPct).toBe(-20);
  });

  it("rejects a non-positive price", () => {
    expect(() => computeMargin({ sellPrice: 0, supplierCost: 1 })).toThrow();
  });
});

describe("breakEvenPrice", () => {
  it("returns the price that hits the target margin exactly", () => {
    const input = { supplierCost: 28.9, shippingCost: 6.5, feePct: 2.9, feeFixed: 0.3, adCost: 12 };
    const price = breakEvenPrice({ ...input, targetMarginPct: 25 });
    expect(computeMargin({ sellPrice: price, ...input }).marginPct).toBeCloseTo(25, 0);
  });
});

describe("pctChange", () => {
  it("handles missing values", () => {
    expect(pctChange(null, 5)).toBeNull();
    expect(pctChange(10, 12.5)).toBe(25);
  });
});
