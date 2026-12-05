/**
 * 🛡️ Margin Guard: protects the profit on products you sell (or plan to sell).
 *
 * For each watchlist item it re-reads the supplier's price and stock, recomputes
 * the real margin after shipping, fees and ads, and warns you before a supplier
 * change quietly eats your profit. It also tells you the price you would need.
 */
import { forProduct } from "../adapters/index.js";
import { type Db, now } from "../db.js";
import { breakEvenPrice, computeMargin, pctChange } from "../margin.js";
import type { WatchItem } from "../models.js";
import { type AgentContext, type AgentResult, money } from "./context.js";

export interface CostReading {
  cost: number | null;
  available: boolean;
}

export function marginOf(w: WatchItem, cost = w.supplierCost) {
  return computeMargin({
    sellPrice: w.sellPrice,
    supplierCost: cost,
    shippingCost: w.shippingCost,
    feePct: w.feePct,
    feeFixed: w.feeFixed,
    adCost: w.adCost,
  });
}

export function priceForTarget(w: WatchItem, cost = w.supplierCost) {
  return breakEvenPrice({
    supplierCost: cost,
    shippingCost: w.shippingCost,
    feePct: w.feePct,
    feeFixed: w.feeFixed,
    adCost: w.adCost,
    targetMarginPct: w.minMarginPct,
  });
}

/** Apply a fresh supplier reading to a watch item and record events. */
export function applyReading(db: Db, w: WatchItem, reading: CostReading, costThresholdPct: number, ts = now()): number {
  let count = 0;
  const cur = w.currency;
  const oldCost = w.supplierCost;
  const oldMargin = marginOf(w).marginPct;

  if (w.supplierAvailable && !reading.available) {
    db.addEvent({
      watchId: w.id,
      type: "supplier_unavailable",
      severity: "bad",
      title: `Your supplier for “${w.name}” is out of stock. Pause ads or switch supplier.`,
    }, ts);
    count++;
  }

  if (reading.cost != null) {
    const change = pctChange(oldCost, reading.cost);
    if (change != null && Math.abs(change) >= costThresholdPct) {
      const m = marginOf(w, reading.cost);
      const up = change > 0;
      db.addEvent({
        watchId: w.id,
        type: "cost_change",
        severity: up ? "warn" : "good",
        title: `Supplier ${up ? "raised" : "lowered"} “${w.name}” ${money(oldCost, cur)} → ${money(reading.cost, cur)} (${up ? "+" : ""}${change}%). Margin ${oldMargin}% → ${m.marginPct}%`,
        detail: { from: oldCost, to: reading.cost, changePct: change, marginBefore: oldMargin, marginAfter: m.marginPct },
      }, ts);
      count++;
    }
    w.supplierCost = reading.cost;
  }

  const m = marginOf(w);
  if (m.marginPct < w.minMarginPct && (reading.cost !== oldCost || oldMargin >= w.minMarginPct)) {
    const target = priceForTarget(w);
    db.addEvent({
      watchId: w.id,
      type: "margin_alert",
      severity: m.profit <= 0 ? "bad" : "warn",
      title:
        m.profit <= 0
          ? `“${w.name}” now loses ${money(-m.profit, cur)} per sale. Sell at ${money(target, cur)} to get back to ${w.minMarginPct}%.`
          : `“${w.name}” margin is ${m.marginPct}% (your floor is ${w.minMarginPct}%). Sell at ${money(target, cur)} or find a cheaper supplier.`,
      detail: { ...m, suggestedPrice: target },
    }, ts);
    count++;
  }

  db.recordWatchCost(w.id, reading.cost ?? w.supplierCost, reading.available, ts);
  db.updateWatch(w.id, { supplierCost: w.supplierCost, supplierAvailable: reading.available, lastChecked: ts, lastError: null });
  return count;
}

export async function runMarginGuard(ctx: AgentContext, w: WatchItem): Promise<AgentResult> {
  ctx.log(`🛡️  Margin Guard → ${w.name}`);
  if (!w.supplierUrl) {
    const events = applyReading(ctx.db, w, { cost: w.supplierCost, available: w.supplierAvailable }, ctx.settings.costChangeThresholdPct);
    return { summary: `${w.name}: margin ${marginOf(w).marginPct}% (manual cost)`, events };
  }
  try {
    const adapter = await forProduct(w.supplierUrl, ctx.fetcher);
    const snap = await adapter.fetchProduct(w.supplierUrl);
    if (!w.image && snap.image) ctx.db.updateWatch(w.id, { image: snap.image });
    const events = applyReading(ctx.db, w, { cost: snap.price, available: snap.available }, ctx.settings.costChangeThresholdPct);
    return { summary: `${w.name}: cost ${money(w.supplierCost, w.currency)}, margin ${marginOf(w).marginPct}%`, events };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    ctx.db.updateWatch(w.id, { lastChecked: now(), lastError: msg });
    throw new Error(`${w.name}: ${msg}`);
  }
}
