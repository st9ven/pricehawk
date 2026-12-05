/** Margin math. Pure functions so it is easy to test and easy to trust. */

export interface MarginInput {
  sellPrice: number;
  supplierCost: number;
  shippingCost?: number;
  /** Payment or marketplace fee, percent of the sell price (e.g. 2.9). */
  feePct?: number;
  /** Fixed fee per order (e.g. 0.30). */
  feeFixed?: number;
  /** Average ad spend per sale (CPA). */
  adCost?: number;
}

export interface MarginResult {
  revenue: number;
  landedCost: number;
  fees: number;
  profit: number;
  marginPct: number;
}

const r2 = (n: number) => Math.round(n * 100 + Math.sign(n) * 1e-7) / 100;
const r1 = (n: number) => Math.round(n * 10 + Math.sign(n) * 1e-7) / 10;

export function computeMargin(i: MarginInput): MarginResult {
  if (!(i.sellPrice > 0)) throw new Error("sellPrice must be positive");
  const landed = i.supplierCost + (i.shippingCost ?? 0);
  const fees = (i.sellPrice * (i.feePct ?? 0)) / 100 + (i.feeFixed ?? 0);
  const profit = i.sellPrice - landed - fees - (i.adCost ?? 0);
  return {
    revenue: r2(i.sellPrice),
    landedCost: r2(landed),
    fees: r2(fees),
    profit: r2(profit),
    marginPct: r1((profit / i.sellPrice) * 100),
  };
}

/** Lowest sell price that still reaches targetMarginPct. */
export function breakEvenPrice(i: Omit<MarginInput, "sellPrice"> & { targetMarginPct?: number }): number {
  const denom = 1 - ((i.feePct ?? 0) + (i.targetMarginPct ?? 0)) / 100;
  if (denom <= 0) throw new Error("fees plus target margin must be below 100%");
  return r2((i.supplierCost + (i.shippingCost ?? 0) + (i.feeFixed ?? 0) + (i.adCost ?? 0)) / denom);
}

export function pctChange(oldV: number | null | undefined, newV: number | null | undefined): number | null {
  if (oldV == null || oldV === 0 || newV == null) return null;
  return r1(((newV - oldV) / oldV) * 100);
}
