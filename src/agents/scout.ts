/**
 * 🔭 Scout: finds products worth selling.
 *
 * Reads the signals the Spy collects across all competitors (the same product
 * showing up at several stores, sell-outs, restocks, price rises) and ranks
 * candidates. With a brain it asks Claude to judge fit with your niche and write
 * the reasoning; without one it ranks by the raw signals.
 */
import { minutesAgo } from "../db.js";
import type { Product } from "../models.js";
import { type AgentContext, type AgentResult, LANGUAGE_NAMES, money } from "./context.js";

const STOP = new Set([
  "the", "and", "for", "with", "new", "set", "pack", "pcs", "piece", "pieces", "mini", "pro", "plus", "men", "women",
  "black", "white", "red", "blue", "green", "pink", "grey", "gray", "small", "medium", "large", "size", "edition", "version",
]);

export function tokens(title: string): Set<string> {
  return new Set(
    title
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9 ]/g, " ")
      .split(/\s+/)
      .filter((t) => t.length >= 3 && !STOP.has(t) && !/^\d+$/.test(t)),
  );
}

export function similarity(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  return inter / (a.size + b.size - inter);
}

export interface Candidate {
  title: string;
  score: number;
  stores: string[];
  minPrice: number | null;
  maxPrice: number | null;
  currency: string;
  signals: string[];
  productIds: number[];
  image?: string | null;
}

/** Group similar products across competitors and score each group by demand signals. */
export function findCandidates(ctx: Pick<AgentContext, "db">, days = 14): Candidate[] {
  const { db } = ctx;
  const competitors = new Map(db.stores().filter((s) => s.kind === "competitor").map((s) => [s.id, s]));
  const products = db.products().filter((p) => competitors.has(p.storeId));
  const events = db.events({ since: minutesAgo(days * 24 * 60), limit: 5000 });

  const signalScore = new Map<number, { score: number; signals: string[] }>();
  const bump = (id: number, pts: number, why: string) => {
    const cur = signalScore.get(id) ?? { score: 0, signals: [] };
    cur.score += pts;
    if (!cur.signals.includes(why)) cur.signals.push(why);
    signalScore.set(id, cur);
  };
  for (const e of events) {
    if (e.productId == null) continue;
    if (e.type === "price_rise") bump(e.productId, 2, "price raised (demand holding)");
    if (e.type === "out_of_stock") bump(e.productId, 2, "sold out");
    if (e.type === "back_in_stock") bump(e.productId, 2, "restocked");
    if (e.type === "new_product") bump(e.productId, 1, "newly launched");
  }

  // Cluster similar titles across different stores (simple single-link clustering).
  const toks = new Map(products.map((p) => [p.id, tokens(p.title)]));
  const groups: Product[][] = [];
  for (const p of products) {
    const g = groups.find((grp) => grp.some((q) => similarity(toks.get(q.id)!, toks.get(p.id)!) >= 0.5));
    if (g) g.push(p);
    else groups.push([p]);
  }

  const out: Candidate[] = [];
  for (const g of groups) {
    const storeNames = [...new Set(g.map((p) => competitors.get(p.storeId)!.name))];
    let score = 0;
    const signals: string[] = [];
    if (storeNames.length >= 2) {
      score += 3 * (storeNames.length - 1);
      signals.push(`sold by ${storeNames.length} competitors`);
    }
    for (const p of g) {
      const s = signalScore.get(p.id);
      if (s) {
        score += s.score;
        for (const why of s.signals) if (!signals.includes(why)) signals.push(why);
      }
    }
    if (score < 2) continue;
    const prices = g.map((p) => p.price).filter((x): x is number => x != null);
    out.push({
      title: g[0].title,
      score,
      stores: storeNames,
      minPrice: prices.length ? Math.min(...prices) : null,
      maxPrice: prices.length ? Math.max(...prices) : null,
      currency: g[0].currency,
      signals,
      productIds: g.map((p) => p.id),
      image: g.find((p) => p.image)?.image,
    });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 12);
}

interface AiOpportunity {
  title: string;
  why: string;
  action: string;
  score: number;
  candidate?: number;
}

export async function runScout(ctx: AgentContext): Promise<AgentResult> {
  ctx.log("🔭  Scout → looking for products worth selling");
  const candidates = findCandidates(ctx);
  if (!candidates.length) return { summary: "Not enough signals yet. The Scout needs a few Spy runs first.", events: 0 };

  const recentTitles = new Set(
    ctx.db.events({ types: ["opportunity"], since: minutesAgo(7 * 24 * 60), limit: 500 }).map((e) => e.title.toLowerCase()),
  );

  let picks: AiOpportunity[];
  if (ctx.brain.enabled) {
    const lang = LANGUAGE_NAMES[ctx.settings.language] ?? ctx.settings.language;
    const prompt = [
      "You are the Scout in Pricehawk, an assistant for an e-commerce seller.",
      `Seller's niche: ${ctx.settings.niche || "not specified (general store)"}. Currency: ${ctx.settings.currency}.`,
      "Below are product groups seen at the seller's competitors, with demand signals collected over the last 14 days.",
      "Pick at most 3 that are the best opportunities for this seller. Be concrete and skeptical: say why the signal",
      "matters, what price point to target given the competitor range, and one next action (e.g. find a supplier, test",
      "an ad angle). Skip anything that does not fit the niche or looks like a brand-protected item.",
      `Write in ${lang}.`,
      'Return a JSON array: [{"candidate": <index>, "title": "...", "why": "...", "action": "...", "score": 1-10}]',
      "",
      JSON.stringify(candidates.map((c, i) => ({ index: i, title: c.title, stores: c.stores, priceRange: [c.minPrice, c.maxPrice], signals: c.signals }))),
    ].join("\n");
    try {
      picks = await ctx.brain.askJson<AiOpportunity[]>(prompt);
    } catch (e) {
      ctx.log(`   brain unavailable (${e instanceof Error ? e.message : e}); using signal ranking`);
      picks = heuristicPicks(candidates);
    }
  } else {
    picks = heuristicPicks(candidates);
  }

  let count = 0;
  for (const pick of picks.slice(0, 3)) {
    const c = candidates[pick.candidate ?? 0] ?? candidates[0];
    const title = `Opportunity: ${pick.title}`;
    if (recentTitles.has(title.toLowerCase())) continue;
    ctx.db.addEvent({
      type: "opportunity",
      severity: "good",
      title,
      productId: c.productIds[0],
      detail: {
        why: pick.why,
        action: pick.action,
        score: pick.score,
        stores: c.stores,
        priceRange: [c.minPrice, c.maxPrice],
        currency: c.currency,
        signals: c.signals,
        image: c.image ?? null,
      },
    });
    count++;
  }
  ctx.db.save();
  return { summary: `${candidates.length} candidates ranked, ${count} new opportunit${count === 1 ? "y" : "ies"}`, events: count };
}

function heuristicPicks(candidates: Candidate[]): AiOpportunity[] {
  return candidates.slice(0, 3).map((c, i) => ({
    candidate: i,
    title: c.title,
    why: `${c.signals[0][0].toUpperCase()}${c.signals[0].slice(1)}, which means other stores are already proving demand. Prices run from ${money(c.minPrice, c.currency)} to ${money(c.maxPrice, c.currency)}, so there is room to enter at ${money(c.minPrice, c.currency)} or below.`,
    action: "Find a supplier and add it to your Margin watchlist to see if the numbers work.",
    score: Math.min(10, c.score),
  }));
}
