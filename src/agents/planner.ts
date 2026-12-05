/**
 * 🦅 Planner: decides the crew's next move.
 *
 * Every tick it looks at what is stale and what changed, picks the next action
 * and hands it to the right agent. Rules are cheap and predictable, so Claude's
 * time is spent on judgement (Scout, Brief), not on scheduling.
 */
import { minutesAgo } from "../db.js";
import { runBrief } from "./brief.js";
import type { AgentContext } from "./context.js";
import { runMarginGuard } from "./marginGuard.js";
import { runScout } from "./scout.js";
import { runSpy } from "./spy.js";

export type Action =
  | { kind: "spy"; storeId: number; label: string }
  | { kind: "guard"; watchId: number; label: string }
  | { kind: "scout"; label: string }
  | { kind: "brief"; label: string };

export function planNext(ctx: Pick<AgentContext, "db" | "settings">, force = false): Action[] {
  const { db, settings } = ctx;
  const actions: Action[] = [];
  for (const s of db.stores()) {
    if (force || !s.lastChecked || s.lastChecked < minutesAgo(settings.storeCheckEvery)) {
      actions.push({ kind: "spy", storeId: s.id, label: `spy_store(${s.name})` });
    }
  }
  for (const w of db.watchlist()) {
    if (force || !w.lastChecked || w.lastChecked < minutesAgo(settings.watchCheckEvery)) {
      actions.push({ kind: "guard", watchId: w.id, label: `guard_margin(${w.name})` });
    }
  }
  const lastScout = db.lastRun("scout");
  const changedSinceScout = db.events({ since: lastScout?.ts ?? "1970", limit: 1, types: ["new_product", "price_rise", "out_of_stock", "back_in_stock"] }).length > 0;
  if (db.stores().length && (force || ((!lastScout || lastScout.ts < minutesAgo(settings.briefEvery)) && changedSinceScout))) {
    actions.push({ kind: "scout", label: "scout_products()" });
  }
  const lastBrief = db.lastRun("brief");
  if (force || !lastBrief || lastBrief.ts < minutesAgo(settings.briefEvery)) {
    actions.push({ kind: "brief", label: "write_brief()" });
  }
  return actions;
}

export async function execute(ctx: AgentContext, action: Action): Promise<void> {
  const agent = action.kind === "guard" ? "margin_guard" : action.kind;
  ctx.log(`Decision: ${action.label}`);
  try {
    let result;
    if (action.kind === "spy") {
      const store = ctx.db.store(action.storeId);
      if (!store) return;
      result = await runSpy(ctx, store);
    } else if (action.kind === "guard") {
      const w = ctx.db.watchItem(action.watchId);
      if (!w) return;
      result = await runMarginGuard(ctx, w);
    } else if (action.kind === "scout") {
      result = await runScout(ctx);
    } else {
      result = await runBrief(ctx);
    }
    ctx.log(`   ✓ ${result.summary}`);
    ctx.db.logRun(agent, action.label, result.summary, true);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    ctx.log(`   ✗ ${msg}`);
    ctx.db.logRun(agent, action.label, msg, false);
  }
}

export async function cycle(ctx: AgentContext, force = false): Promise<number> {
  const actions = planNext(ctx, force);
  // Spy and Guard first so Scout and Brief see fresh data.
  const order = { spy: 0, guard: 1, scout: 2, brief: 3 };
  actions.sort((a, b) => order[a.kind] - order[b.kind]);
  for (const a of actions) await execute(ctx, a);
  return actions.length;
}
