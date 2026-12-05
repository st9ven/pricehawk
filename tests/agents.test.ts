import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { runBrief } from "../src/agents/brief.js";
import type { AgentContext } from "../src/agents/context.js";
import { applyReading, marginOf } from "../src/agents/marginGuard.js";
import { planNext } from "../src/agents/planner.js";
import { findCandidates, runScout, similarity, tokens } from "../src/agents/scout.js";
import { diffCatalog } from "../src/agents/spy.js";
import { Brain } from "../src/brain.js";
import { DEFAULT_SETTINGS } from "../src/config.js";
import { Db } from "../src/db.js";
import { Fetcher } from "../src/http.js";
import type { ProductSnapshot } from "../src/models.js";

const snap = (id: string, title: string, price: number, extra: Partial<ProductSnapshot> = {}): ProductSnapshot => ({
  externalId: id,
  title,
  url: `https://s.example/products/${id}`,
  price,
  currency: "USD",
  available: true,
  ...extra,
});
const day = (d: number) => new Date(Date.UTC(2026, 10, 1 + d)).toISOString();

let ctx: AgentContext;
beforeEach(() => {
  const dir = mkdtempSync(join(tmpdir(), "hawk-"));
  const settings = { ...DEFAULT_SETTINGS, brain: "off" as const };
  ctx = { db: new Db(join(dir, "db.json")), settings, fetcher: new Fetcher(0), brain: new Brain(settings, "off"), log: () => {} };
});

describe("Spy diff", () => {
  it("saves a silent baseline, then reports changes", () => {
    const store = ctx.db.addStore("Rival", "https://rival.example", "shopify");
    const n0 = diffCatalog(ctx.db, store, [snap("a", "Lick Mat", 15), snap("b", "Fountain", 40)], { priceChangeThresholdPct: 3, baseline: true, ts: day(0) });
    expect(n0).toBe(0);

    const n1 = diffCatalog(
      ctx.db,
      store,
      [snap("a", "Lick Mat", 12), snap("b", "Fountain", 40, { available: false }), snap("c", "Cat Tunnel", 22)],
      { priceChangeThresholdPct: 3, baseline: false, ts: day(1) },
    );
    expect(n1).toBe(3);
    const types = ctx.db.events().map((e) => e.type).sort();
    expect(types).toEqual(["new_product", "out_of_stock", "price_drop"]);
  });

  it("ignores price noise below the threshold", () => {
    const store = ctx.db.addStore("Rival", "https://rival.example", "shopify");
    diffCatalog(ctx.db, store, [snap("a", "Lick Mat", 15)], { priceChangeThresholdPct: 3, baseline: true });
    expect(diffCatalog(ctx.db, store, [snap("a", "Lick Mat", 15.2)], { priceChangeThresholdPct: 3, baseline: false })).toBe(0);
  });

  it("flags a discount that is not really a discount", () => {
    const store = ctx.db.addStore("Rival", "https://rival.example", "shopify");
    const opts = { priceChangeThresholdPct: 3, baseline: false };
    diffCatalog(ctx.db, store, [snap("a", "Dog Bed", 45)], { ...opts, baseline: true, ts: new Date(Date.now() - 10 * 864e5).toISOString() });
    diffCatalog(ctx.db, store, [snap("a", "Dog Bed", 49)], { ...opts, ts: new Date(Date.now() - 5 * 864e5).toISOString() });
    diffCatalog(ctx.db, store, [snap("a", "Dog Bed", 49, { compareAt: 69 })], opts);
    expect(ctx.db.events({ types: ["fake_discount"] })).toHaveLength(1);
  });

  it("reports removed products", () => {
    const store = ctx.db.addStore("Rival", "https://rival.example", "shopify");
    diffCatalog(ctx.db, store, [snap("a", "A", 10), snap("b", "B", 10)], { priceChangeThresholdPct: 3, baseline: true });
    diffCatalog(ctx.db, store, [snap("a", "A", 10)], { priceChangeThresholdPct: 3, baseline: false });
    expect(ctx.db.events({ types: ["removed"] })).toHaveLength(1);
    expect(ctx.db.products(store.id)).toHaveLength(1);
  });
});

describe("Margin Guard", () => {
  const add = () =>
    ctx.db.addWatch({ name: "Groomer", supplierCost: 21, shippingCost: 6.5, sellPrice: 64.99, feePct: 2.9, feeFixed: 0.3, adCost: 12, minMarginPct: 25, currency: "USD" });

  it("alerts on a supplier price rise that breaks the margin floor", () => {
    const w = add();
    expect(marginOf(w).marginPct).toBeGreaterThan(25);
    const n = applyReading(ctx.db, w, { cost: 28.9, available: true }, 5);
    expect(n).toBe(2);
    const alert = ctx.db.events({ types: ["margin_alert"] })[0];
    expect(alert.detail.suggestedPrice).toBeGreaterThan(64.99);
  });

  it("does not repeat the margin alert when nothing changed", () => {
    const w = add();
    applyReading(ctx.db, w, { cost: 28.9, available: true }, 5);
    expect(applyReading(ctx.db, ctx.db.watchItem(w.id)!, { cost: 28.9, available: true }, 5)).toBe(0);
  });

  it("alerts once when the supplier sells out", () => {
    const w = add();
    expect(applyReading(ctx.db, w, { cost: 21, available: false }, 5)).toBe(1);
    expect(applyReading(ctx.db, ctx.db.watchItem(w.id)!, { cost: 21, available: false }, 5)).toBe(0);
  });
});

describe("Scout", () => {
  it("matches the same product across stores by title", () => {
    expect(similarity(tokens("Pet Water Fountain 2L Stainless"), tokens("Stainless Steel Pet Water Fountain"))).toBeGreaterThanOrEqual(0.5);
    expect(similarity(tokens("Pet Water Fountain"), tokens("Dog Harness"))).toBe(0);
  });

  it("ranks products several competitors sell, and writes opportunities without a brain", async () => {
    const a = ctx.db.addStore("A", "https://a.example", "shopify");
    const b = ctx.db.addStore("B", "https://b.example", "shopify");
    diffCatalog(ctx.db, a, [snap("1", "Pet Water Fountain 2L", 40), snap("2", "Rope Toy", 9)], { priceChangeThresholdPct: 3, baseline: true });
    diffCatalog(ctx.db, b, [snap("3", "Pet Water Fountain 2L Quiet", 37)], { priceChangeThresholdPct: 3, baseline: true });
    const c = findCandidates(ctx);
    expect(c[0].stores).toEqual(["A", "B"]);
    const r = await runScout(ctx);
    expect(r.events).toBe(1);
  });
});

describe("Brief and planner", () => {
  it("writes a plain brief that leads with the most urgent thing", async () => {
    const w = ctx.db.addWatch({ name: "Collar", supplierCost: 4, shippingCost: 2, sellPrice: 20, feePct: 0, feeFixed: 0, adCost: 0, minMarginPct: 25, currency: "USD" });
    applyReading(ctx.db, w, { cost: 4, available: false }, 5);
    await runBrief(ctx, "1970-01-01T00:00:00Z");
    const brief = ctx.db.events({ types: ["brief"] })[0];
    expect(brief.title).toMatch(/out of stock/);
  });

  it("plans a spy run for unchecked stores", () => {
    ctx.db.addStore("A", "https://a.example", "shopify");
    expect(planNext(ctx).map((a) => a.kind)).toContain("spy");
  });
});
