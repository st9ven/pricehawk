/**
 * Demo mode: fills a separate database with three weeks of realistic activity
 * from fictional stores, produced by running the real Spy and Margin Guard
 * logic over simulated catalogs. Lets anyone see Pricehawk working in seconds,
 * without a store, an API key or network access.
 */
import { join } from "node:path";
import { runBrief } from "./agents/brief.js";
import type { AgentContext } from "./agents/context.js";
import { applyReading } from "./agents/marginGuard.js";
import { runScout } from "./agents/scout.js";
import { diffCatalog } from "./agents/spy.js";
import { Brain } from "./brain.js";
import { DEFAULT_SETTINGS, hawkHome, type Settings } from "./config.js";
import { Db } from "./db.js";
import { Fetcher } from "./http.js";
import type { ProductSnapshot } from "./models.js";

export const demoDbPath = () => join(hawkHome(), "demo.json");

// Deterministic randomness so every demo looks the same.
function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

interface DemoProduct {
  id: string;
  title: string;
  type: string;
  price: number;
  launchDay?: number;
}

const STORES: { name: string; url: string; products: DemoProduct[] }[] = [
  {
    name: "Pawsome Supply",
    url: "https://pawsome-supply.example",
    products: [
      { id: "ps1", title: "Self-Cleaning Slicker Brush", type: "Grooming", price: 24.99 },
      { id: "ps2", title: "Stainless Pet Water Fountain 2L", type: "Feeding", price: 39.99 },
      { id: "ps3", title: "Slow Feeder Puzzle Bowl", type: "Feeding", price: 19.99 },
      { id: "ps4", title: "Reflective No-Pull Harness", type: "Walking", price: 34.99 },
      { id: "ps5", title: "Orthopedic Memory Foam Dog Bed", type: "Beds", price: 89.0 },
      { id: "ps6", title: "Silicone Lick Mat", type: "Enrichment", price: 14.99 },
      { id: "ps7", title: "Collapsible Travel Bowl", type: "Travel", price: 9.99 },
      { id: "ps8", title: "Rechargeable LED Dog Collar", type: "Walking", price: 22.0 },
      { id: "ps9", title: "Cordless Pet Hair Vacuum Groomer", type: "Grooming", price: 64.99, launchDay: 9 },
      { id: "ps10", title: "Calming Donut Cat Bed", type: "Beds", price: 44.99, launchDay: 15 },
    ],
  },
  {
    name: "Tail & Whisker Co",
    url: "https://tailandwhisker.example",
    products: [
      { id: "tw1", title: "Pet Water Fountain Stainless Steel 2L", type: "Feeding", price: 42.0 },
      { id: "tw2", title: "Cat Tunnel Collapsible 3-Way", type: "Toys", price: 21.99 },
      { id: "tw3", title: "Silicone Lick Mat with Suction", type: "Enrichment", price: 16.99 },
      { id: "tw4", title: "Interactive Laser Cat Toy", type: "Toys", price: 27.5 },
      { id: "tw5", title: "Grooming Glove Deshedding", type: "Grooming", price: 12.99 },
      { id: "tw6", title: "Window Perch Cat Hammock", type: "Furniture", price: 36.0 },
      { id: "tw7", title: "Automatic Smart Pet Feeder", type: "Feeding", price: 79.99 },
      { id: "tw8", title: "Calming Donut Pet Bed", type: "Beds", price: 49.0 },
      { id: "tw9", title: "Cordless Pet Hair Vacuum Groomer Kit", type: "Grooming", price: 69.0, launchDay: 12 },
    ],
  },
  {
    name: "Urban Hound",
    url: "https://urbanhound.example",
    products: [
      { id: "uh1", title: "No-Pull Dog Harness Reflective", type: "Walking", price: 29.99 },
      { id: "uh2", title: "Rechargeable LED Collar USB", type: "Walking", price: 19.99 },
      { id: "uh3", title: "Dog Car Seat Cover Waterproof", type: "Travel", price: 54.99 },
      { id: "uh4", title: "Portable Dog Water Bottle", type: "Travel", price: 17.99 },
      { id: "uh5", title: "Durable Chew Toy Set", type: "Toys", price: 24.0 },
      { id: "uh6", title: "Orthopedic Dog Bed Memory Foam", type: "Beds", price: 79.0 },
      { id: "uh7", title: "Pet Water Fountain 2L Quiet Pump", type: "Feeding", price: 36.99, launchDay: 6 },
      { id: "uh8", title: "Self-Cleaning Slicker Brush Pro", type: "Grooming", price: 21.99 },
    ],
  },
];

const WATCH = [
  { name: "Silicone Lick Mat", sell: 16.99, cost: 2.1, ship: 1.9, ad: 3.0, path: [[0, 2.1]], url: "https://www.aliexpress.com/item/1005001234567890.html" },
  { name: "Stainless Pet Water Fountain", sell: 39.99, cost: 11.4, ship: 4.5, ad: 7.5, path: [[0, 11.4], [8, 12.1], [16, 14.6]], url: "https://www.aliexpress.com/item/1005002345678901.html" },
  { name: "Reflective No-Pull Harness", sell: 29.99, cost: 6.8, ship: 3.2, ad: 6.0, path: [[0, 6.8], [11, 6.1]], url: "https://www.aliexpress.com/item/1005003456789012.html" },
  { name: "Rechargeable LED Collar", sell: 19.99, cost: 3.9, ship: 2.6, ad: 4.5, path: [[0, 3.9]], url: "https://www.aliexpress.com/item/1005004567890123.html", outDay: 18 },
  { name: "Cordless Pet Hair Groomer", sell: 64.99, cost: 21.0, ship: 6.5, ad: 12.0, path: [[0, 21.0], [14, 23.9], [19, 28.9]], url: "https://www.aliexpress.com/item/1005005678901234.html" },
];

const DAYS = 21;

export async function seedDemo(log: (s: string) => void = () => {}): Promise<Db> {
  const db = new Db(demoDbPath());
  db.reset();
  const settings: Settings = { ...DEFAULT_SETTINGS, niche: "pet accessories (dogs and cats)", brain: "off" };
  const ctx: AgentContext = { db, settings, fetcher: new Fetcher(), brain: new Brain(settings, "off"), log };
  const rand = rng(42);
  const dayTs = (d: number, h = 9) => new Date(Date.now() - (DAYS - d) * 86400_000 + h * 3600_000 - 12 * 3600_000).toISOString().replace(/\.\d{3}Z$/, "Z");

  const stores = STORES.map((s) => ({ def: s, store: db.addStore(s.name, s.url, "shopify") }));
  const state = new Map<string, { price: number; compareAt: number | null; available: boolean }>();

  for (let d = 0; d <= DAYS; d++) {
    for (const { def, store } of stores) {
      const snaps: ProductSnapshot[] = [];
      for (const p of def.products) {
        if (p.launchDay != null && d < p.launchDay) continue;
        let st = state.get(p.id) ?? { price: p.price, compareAt: null, available: true };
        if (d > 0) {
          const r = rand();
          if (r < 0.035) st = { ...st, price: Math.round(st.price * 0.85 * 100) / 100 - 0.01 };
          else if (r < 0.06) st = { ...st, price: Math.round(st.price * 1.12 * 100) / 100 };
          else if (r < 0.085) st = { ...st, available: !st.available };
        }
        // Scripted stories that make the demo worth reading.
        if (p.id === "tw1" && d === 7) st = { ...st, available: false };
        if (p.id === "tw1" && d === 10) st = { ...st, available: true, price: 44.0 };
        if (p.id === "ps2" && d === 13) st = { ...st, available: false };
        if (p.id === "ps2" && d === 16) st = { ...st, available: true };
        if (p.id === "uh7" && d === 17) st = { ...st, price: 32.99 };
        if (p.id === "tw8" && d === 18) st = { ...st, price: 49.0, compareAt: 69.0 };
        if (p.id === "tw8" && d === 5) st = { ...st, price: 45.0 };
        if (p.id === "tw8" && d === 11) st = { ...st, price: 49.0 };
        if (p.id === "ps9" && d === 19) st = { ...st, available: false };
        state.set(p.id, st);
        snaps.push({
          externalId: p.id,
          title: p.title,
          url: `${def.url}/products/${p.id}`,
          price: st.price,
          compareAt: st.compareAt,
          currency: "USD",
          available: st.available,
          productType: p.type,
          vendor: def.name,
          image: null,
        });
      }
      diffCatalog(db, store, snaps, { priceChangeThresholdPct: 3, baseline: d === 0, ts: dayTs(d, 8) });
      db.updateStore(store.id, { lastChecked: dayTs(d, 8), currency: "USD" });
      db.logRun("spy", `spy_store(${store.name})`, `${snaps.length} products checked at ${store.name}`, true, dayTs(d, 8));
    }
  }

  for (const w of WATCH) {
    const item = db.addWatch({
      name: w.name,
      supplierUrl: w.url,
      supplierCost: w.cost,
      shippingCost: w.ship,
      sellPrice: w.sell,
      feePct: 2.9,
      feeFixed: 0.3,
      adCost: w.ad,
      minMarginPct: 25,
      currency: "USD",
      addedAt: dayTs(0, 10),
    });
    for (let d = 1; d <= DAYS; d++) {
      const cost = [...w.path].reverse().find(([day]) => d >= day)![1];
      const available = !(w.outDay != null && d >= w.outDay);
      applyReading(db, db.watchItem(item.id)!, { cost, available }, 5, dayTs(d, 10));
    }
    db.logRun("margin_guard", `guard_margin(${w.name})`, `${w.name} checked`, true, dayTs(DAYS, 10));
  }

  await runScout(ctx);
  db.logRun("scout", "scout_products()", "Ranked candidates across 3 competitors", true);
  await runBrief(ctx, dayTs(DAYS - 3));
  db.logRun("brief", "write_brief()", "Brief written", true);
  db.save();
  return db;
}
