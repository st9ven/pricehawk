/** Actions shared by the CLI and the dashboard API. */
import { forProduct, forStore } from "./adapters/index.js";
import type { AgentContext } from "./agents/context.js";
import { marginOf, priceForTarget } from "./agents/marginGuard.js";
import { Brain } from "./brain.js";
import { loadSettings, type Settings } from "./config.js";
import { Db } from "./db.js";
import { Fetcher } from "./http.js";
import type { Store, StoreKind, WatchItem } from "./models.js";

export function makeContext(opts: { dbPath?: string; settings?: Settings; log?: (s: string) => void } = {}): AgentContext {
  const settings = opts.settings ?? loadSettings();
  return {
    db: new Db(opts.dbPath),
    settings,
    fetcher: new Fetcher(settings.requestDelay),
    brain: new Brain(settings),
    log: opts.log ?? ((s) => console.log(s)),
  };
}

export function normalizeUrl(url: string): string {
  const u = new URL(url.trim().includes("://") ? url.trim() : `https://${url.trim()}`);
  return `${u.protocol}//${u.host}`;
}

export async function addStore(ctx: AgentContext, rawUrl: string, name?: string, kind: StoreKind = "competitor"): Promise<Store> {
  const url = normalizeUrl(rawUrl);
  const adapter = await forStore(url, ctx.fetcher);
  const label = name || new URL(url).host.replace(/^www\./, "").split(".")[0].replace(/[-_]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  return ctx.db.addStore(label, url, adapter.info.name, kind);
}

export interface WatchInput {
  name?: string;
  supplierUrl?: string | null;
  supplierCost?: number | null;
  sellPrice: number;
  shippingCost?: number;
  feePct?: number;
  feeFixed?: number;
  adCost?: number;
  minMarginPct?: number;
}

export async function addWatch(ctx: AgentContext, input: WatchInput): Promise<WatchItem> {
  const s = ctx.settings;
  let cost = input.supplierCost ?? null;
  let name = input.name;
  let image: string | null = null;
  let available = true;
  if (input.supplierUrl && (cost == null || !name)) {
    const adapter = await forProduct(input.supplierUrl, ctx.fetcher);
    const snap = await adapter.fetchProduct(input.supplierUrl);
    cost ??= snap.price;
    name ||= snap.title.slice(0, 80);
    image = snap.image ?? null;
    available = snap.available;
  }
  if (cost == null) throw new Error("Could not read the supplier price. Pass the cost manually (--cost).");
  if (!(input.sellPrice > 0)) throw new Error("Sell price must be positive.");
  return ctx.db.addWatch({
    name: name || "Untitled product",
    supplierUrl: input.supplierUrl ?? null,
    supplierCost: cost,
    shippingCost: input.shippingCost ?? 0,
    sellPrice: input.sellPrice,
    feePct: input.feePct ?? s.feePct,
    feeFixed: input.feeFixed ?? s.feeFixed,
    adCost: input.adCost ?? s.adCost,
    minMarginPct: input.minMarginPct ?? s.minMarginPct,
    currency: s.currency,
    supplierAvailable: available,
    image,
  });
}

export function watchView(db: Db, w: WatchItem) {
  const m = marginOf(w);
  let target: number | null = null;
  try {
    target = priceForTarget(w);
  } catch {
    target = null;
  }
  const history = db.history("w", w.id);
  const first = history[0]?.price ?? w.supplierCost;
  return { ...w, margin: m, targetPrice: target, costHistory: history, costChangePct: first ? Math.round(((w.supplierCost - first) / first) * 1000) / 10 : 0 };
}
