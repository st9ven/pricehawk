/**
 * 📰 Brief: turns the raw events into a short "what happened and what to do" note.
 */
import { EVENT_TYPES, type EventType } from "../models.js";
import { type AgentContext, type AgentResult, LANGUAGE_NAMES } from "./context.js";

export async function runBrief(ctx: AgentContext, sinceIso?: string): Promise<AgentResult> {
  ctx.log("📰  Brief → summarising what changed");
  const lastBrief = ctx.db.events({ types: ["brief"], limit: 1 })[0];
  const since = sinceIso ?? lastBrief?.ts ?? new Date(Date.now() - 24 * 3600_000).toISOString();
  const events = ctx.db.events({ since, limit: 400 }).filter((e) => e.type !== "brief");
  if (!events.length) return { summary: "Nothing new since the last brief", events: 0 };

  const counts: Partial<Record<EventType, number>> = {};
  for (const e of events) counts[e.type] = (counts[e.type] ?? 0) + 1;
  const priority = ["supplier_unavailable", "margin_alert", "cost_change", "price_drop", "opportunity", "new_product", "out_of_stock", "price_rise", "back_in_stock", "fake_discount", "removed"];
  const top = [...events].sort((a, b) => priority.indexOf(a.type) - priority.indexOf(b.type)).slice(0, 25);

  let markdown: string;
  if (ctx.brain.enabled) {
    const lang = LANGUAGE_NAMES[ctx.settings.language] ?? ctx.settings.language;
    const prompt = [
      "You are Pricehawk, a calm, sharp analyst for an e-commerce seller.",
      `Seller's niche: ${ctx.settings.niche || "general"}. Write in ${lang}.`,
      "Write a brief for the seller from the events below: a one-line headline, then 3 to 5 short bullets on what",
      "matters most (money at risk first), then one line starting with '→' with the single most important action.",
      "Use plain markdown, no headings, under 120 words. Do not invent numbers that are not in the events.",
      "",
      JSON.stringify(top.map((e) => ({ type: e.type, title: e.title }))),
    ].join("\n");
    try {
      markdown = (await ctx.brain.ask(prompt)).trim();
    } catch (e) {
      ctx.log(`   brain unavailable (${e instanceof Error ? e.message : e}); writing a plain brief`);
      markdown = plainBrief(counts, top);
    }
  } else {
    markdown = plainBrief(counts, top);
  }

  ctx.db.addEvent({
    type: "brief",
    severity: "info",
    title: markdown.split("\n")[0].replace(/^[#*\s]+|[*]+$/g, "").slice(0, 160),
    detail: { markdown, counts, since },
  });
  ctx.db.save();
  return { summary: `Brief written from ${events.length} events`, events: 1 };
}

const PHRASES: Record<EventType, [string, string]> = {
  new_product: ["new competitor product", "new competitor products"],
  price_drop: ["competitor price cut", "competitor price cuts"],
  price_rise: ["competitor price rise", "competitor price rises"],
  out_of_stock: ["competitor sell-out", "competitor sell-outs"],
  back_in_stock: ["restock", "restocks"],
  removed: ["removed product", "removed products"],
  fake_discount: ["fake discount", "fake discounts"],
  cost_change: ["supplier cost change", "supplier cost changes"],
  margin_alert: ["margin alert", "margin alerts"],
  supplier_unavailable: ["supplier stock-out", "supplier stock-outs"],
  opportunity: ["new opportunity", "new opportunities"],
  brief: ["brief", "briefs"],
};

function plainBrief(counts: Partial<Record<EventType, number>>, top: { type: EventType; title: string; severity?: string }[]): string {
  const parts = Object.entries(counts).map(([t, n]) => `${n} ${PHRASES[t as EventType][n === 1 ? 0 : 1]}`);
  const urgent = top.find((e) => ["supplier_unavailable", "margin_alert", "cost_change", "price_drop"].includes(e.type));
  const headline = urgent ? urgent.title : `${parts[0] ?? "No changes"}, nothing urgent.`;
  const bullets = top.filter((e) => e !== urgent).slice(0, 4).map((e) => `- ${e.title}`);
  return [
    headline,
    `Since the last brief: ${parts.join(", ")}.`,
    ...bullets,
    urgent ? `→ Start with ${EVENT_TYPES[urgent.type].toLowerCase()}: fix it before you spend more on ads.` : "→ Review the new opportunities.",
  ].join("\n");
}
