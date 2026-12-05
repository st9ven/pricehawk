/**
 * 🕵️ Spy: watches competitor stores.
 *
 * Downloads each competitor's catalog, compares it with the last snapshot and
 * reports what changed: new products, price moves, stock-outs, restocks,
 * removed products and "discounts" that are not real.
 */
import { byName } from "../adapters/index.js";
import { type Db, minutesAgo, now } from "../db.js";
import { pctChange } from "../margin.js";
import type { ProductSnapshot, Store } from "../models.js";
import { type AgentContext, type AgentResult, money } from "./context.js";

export interface DiffOptions {
  priceChangeThresholdPct: number;
  /** First scan of a store only records a baseline; no "new product" spam. */
  baseline: boolean;
  ts?: string;
}

/** Compare a fresh catalog with what we stored and record events. Pure apart from the Db. */
export function diffCatalog(db: Db, store: Store, snaps: ProductSnapshot[], opts: DiffOptions): number {
  const ts = opts.ts ?? now();
  const before = new Map(db.products(store.id).map((p) => [p.externalId, { ...p }]));
  const seen = new Set<string>();
  let count = 0;

  for (const snap of snaps) {
    seen.add(snap.externalId);
    const old = before.get(snap.externalId);
    const historyBefore = old ? db.history("p", old.id) : [];
    const p = db.upsertProduct(store.id, snap, ts);
    const base = { storeId: store.id, productId: p.id };
    const cur = snap.currency || store.currency || "USD";

    if (!old) {
      if (!opts.baseline) {
        db.addEvent({
          ...base,
          type: "new_product",
          severity: "info",
          title: `${store.name} launched “${snap.title}” at ${money(snap.price, cur)}`,
          detail: { price: snap.price, productType: snap.productType, compareAt: snap.compareAt },
        }, ts);
        count++;
      }
      continue;
    }

    const change = pctChange(old.price, snap.price);
    if (change != null && Math.abs(change) >= opts.priceChangeThresholdPct) {
      const drop = change < 0;
      db.addEvent({
        ...base,
        type: drop ? "price_drop" : "price_rise",
        severity: drop ? "warn" : "good",
        title: `${store.name} ${drop ? "cut" : "raised"} “${snap.title}” ${money(old.price, cur)} → ${money(snap.price, cur)} (${change > 0 ? "+" : ""}${change}%)`,
        detail: { from: old.price, to: snap.price, changePct: change },
      }, ts);
      count++;
    }

    if (old.available && !snap.available) {
      db.addEvent({ ...base, type: "out_of_stock", severity: "good", title: `“${snap.title}” sold out at ${store.name}`, detail: { price: snap.price } }, ts);
      count++;
    } else if (!old.available && snap.available) {
      db.addEvent({ ...base, type: "back_in_stock", severity: "info", title: `“${snap.title}” is back in stock at ${store.name}`, detail: { price: snap.price } }, ts);
      count++;
    }

    // Fake discount: a "was" price appears (or rises) but the price is not lower than it recently was.
    const newCompare = snap.compareAt ?? null;
    if (newCompare && snap.price != null && (old.compareAt ?? 0) < newCompare) {
      const recent = historyBefore.filter((h) => h.ts >= minutesAgo(30 * 24 * 60) && h.price != null);
      const recentLow = recent.length ? Math.min(...recent.map((h) => h.price as number)) : null;
      if (recentLow != null && snap.price >= recentLow) {
        db.addEvent({
          ...base,
          type: "fake_discount",
          severity: "info",
          title: `${store.name} shows “${snap.title}” as ${money(newCompare, cur)} → ${money(snap.price, cur)}, but it sold for ${money(recentLow, cur)} in the last 30 days`,
          detail: { compareAt: newCompare, price: snap.price, recentLow },
        }, ts);
        count++;
      }
    }
  }

  for (const [externalId, old] of before) {
    if (!seen.has(externalId)) {
      db.markRemoved(old.id);
      if (!opts.baseline) {
        db.addEvent({ storeId: store.id, productId: old.id, type: "removed", severity: "info", title: `${store.name} removed “${old.title}”` }, ts);
        count++;
      }
    }
  }
  db.save();
  return count;
}

export async function runSpy(ctx: AgentContext, store: Store): Promise<AgentResult> {
  const adapter = byName(store.platform, ctx.fetcher);
  ctx.log(`🕵️  Spy → ${store.name} (${store.url})`);
  try {
    const snaps = await adapter.fetchCatalog(store.url);
    const baseline = !store.lastChecked;
    const events = diffCatalog(ctx.db, store, snaps, {
      priceChangeThresholdPct: ctx.settings.priceChangeThresholdPct,
      baseline,
    });
    ctx.db.updateStore(store.id, { lastChecked: now(), lastError: null, currency: snaps[0]?.currency ?? store.currency });
    const summary = baseline
      ? `Baseline saved: ${snaps.length} products at ${store.name}`
      : `${snaps.length} products checked at ${store.name}, ${events} change(s)`;
    return { summary, events };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    ctx.db.updateStore(store.id, { lastChecked: now(), lastError: msg });
    throw new Error(`${store.name}: ${msg}`);
  }
}
