/** Local dashboard server. Binds to 127.0.0.1 only: your data never leaves your machine. */
import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ADAPTERS } from "./adapters/index.js";
import type { AgentContext } from "./agents/context.js";
import { cycle } from "./agents/planner.js";
import { saveSettings } from "./config.js";
import { minutesAgo } from "./db.js";
import { EVENT_TYPES, type EventStatus, type EventType } from "./models.js";
import { addStore, addWatch, watchView } from "./services.js";
import { VERSION } from "./version.js";

const here = dirname(fileURLToPath(import.meta.url));
const DASHBOARD = join(here, "..", "dashboard", "index.html");

export interface ServerOptions {
  port: number;
  demo?: boolean;
  logs?: string[];
}

export function startServer(ctx: AgentContext, opts: ServerOptions) {
  let running = false;
  const logs = opts.logs ?? [];

  const routes: [string, RegExp, (m: RegExpMatchArray, body: any, url: URL) => unknown | Promise<unknown>][] = [
    ["GET", /^\/api\/overview$/, () => overview(ctx, opts, running)],
    ["GET", /^\/api\/events$/, (_m, _b, url) =>
      ctx.db.events({
        status: (url.searchParams.get("status") as EventStatus) || undefined,
        types: url.searchParams.get("types")?.split(",").filter(Boolean) as EventType[] | undefined,
        limit: Number(url.searchParams.get("limit") ?? 200),
      })],
    ["POST", /^\/api\/events\/(\d+)$/, (m, body) => {
      ctx.db.setEventStatus(Number(m[1]), body.status);
      return { ok: true };
    }],
    ["POST", /^\/api\/events\/bulk$/, (_m, body) => {
      for (const id of body.ids ?? []) ctx.db.setEventStatus(Number(id), body.status);
      ctx.db.save();
      return { ok: true };
    }],
    ["GET", /^\/api\/stores$/, () => ctx.db.stores().map((s) => ({ ...s, ...ctx.db.storeStats(s.id) }))],
    ["POST", /^\/api\/stores$/, async (_m, body) => guardDemo(opts) ?? addStore(ctx, body.url, body.name, body.kind)],
    ["DELETE", /^\/api\/stores\/(\d+)$/, (m) => guardDemo(opts) ?? (ctx.db.removeStore(Number(m[1])), { ok: true })],
    ["GET", /^\/api\/stores\/(\d+)\/products$/, (m) =>
      ctx.db.products(Number(m[1])).map((p) => {
        const h = ctx.db.history("p", p.id);
        return { ...p, history: h.slice(-30) };
      })],
    ["GET", /^\/api\/watch$/, () => ctx.db.watchlist().map((w) => watchView(ctx.db, w))],
    ["POST", /^\/api\/watch$/, async (_m, body) => guardDemo(opts) ?? addWatch(ctx, body)],
    ["DELETE", /^\/api\/watch\/(\d+)$/, (m) => guardDemo(opts) ?? (ctx.db.removeWatch(Number(m[1])), { ok: true })],
    ["GET", /^\/api\/runs$/, () => ctx.db.runs(50)],
    ["GET", /^\/api\/logs$/, () => logs.slice(-200)],
    ["GET", /^\/api\/settings$/, () => ({ ...ctx.settings, adapters: ADAPTERS.map((a) => ({ ...a.info, matches: undefined })) })],
    ["POST", /^\/api\/settings$/, (_m, body) => {
      if (opts.demo) return guardDemo(opts);
      const allowed = ["niche", "currency", "feePct", "feeFixed", "adCost", "minMarginPct", "language", "storeCheckEvery", "watchCheckEvery", "briefEvery", "priceChangeThresholdPct", "costChangeThresholdPct"];
      for (const k of allowed) if (k in body) (ctx.settings as any)[k] = body[k];
      saveSettings(ctx.settings);
      return ctx.settings;
    }],
    ["POST", /^\/api\/run$/, () => {
      if (opts.demo) return guardDemo(opts);
      if (running) return { ok: false, message: "Already running" };
      running = true;
      cycle(ctx, true).finally(() => (running = false));
      return { ok: true };
    }],
  ];

  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    try {
      if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
        return res.end(readFileSync(DASHBOARD));
      }
      for (const [method, re, handler] of routes) {
        const m = url.pathname.match(re);
        if (m && req.method === method) {
          const body = method === "GET" ? {} : await readBody(req);
          const out = await handler(m, body, url);
          res.writeHead(200, { "content-type": "application/json" });
          return res.end(JSON.stringify(out));
        }
      }
      res.writeHead(404, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "Not found" }));
    } catch (e) {
      res.writeHead(400, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }));
    }
  });
  server.listen(opts.port, "127.0.0.1");
  return server;
}

function guardDemo(opts: ServerOptions) {
  if (opts.demo) throw new Error("This is demo data. Run `npx pricehawk setup` to watch real stores.");
  return undefined;
}

function readBody(req: IncomingMessage): Promise<any> {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (c) => {
      data += c;
      if (data.length > 1e6) req.destroy();
    });
    req.on("end", () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch (e) {
        reject(e);
      }
    });
  });
}

function overview(ctx: AgentContext, opts: ServerOptions, running: boolean) {
  const { db, settings } = ctx;
  const day = minutesAgo(24 * 60);
  const week = minutesAgo(7 * 24 * 60);
  const allEvents = db.events({ limit: 5000 });
  const latest = allEvents[0]?.ts;
  // In demo mode "today" is anchored to the newest event so the numbers look alive.
  const since = opts.demo && latest ? new Date(Date.parse(latest) - 24 * 3600_000).toISOString() : day;
  const today = allEvents.filter((e) => e.ts >= since);
  const needsYou = allEvents.filter((e) => e.status === "new" && (e.severity === "bad" || e.severity === "warn") && e.type !== "brief");
  const watch = db.watchlist().map((w) => watchView(db, w));
  const atRisk = watch.filter((w) => w.margin.marginPct < w.minMarginPct || !w.supplierAvailable);
  const series = (types: EventType[]) => {
    const out: number[] = [];
    const end = latest && opts.demo ? Date.parse(latest) : Date.now();
    for (let i = 13; i >= 0; i--) {
      const a = new Date(end - (i + 1) * 86400_000).toISOString();
      const b = new Date(end - i * 86400_000).toISOString();
      out.push(allEvents.filter((e) => types.includes(e.type) && e.ts > a && e.ts <= b).length);
    }
    return out;
  };
  return {
    version: VERSION,
    demo: !!opts.demo,
    running,
    brain: ctx.brain.describe(),
    brainMode: ctx.brain.mode,
    niche: settings.niche,
    currency: settings.currency,
    counts: {
      stores: db.stores().length,
      products: db.products().length,
      watch: watch.length,
      atRisk: atRisk.length,
      needsYou: needsYou.length,
      today: today.filter((e) => e.type !== "brief").length,
      opportunities: allEvents.filter((e) => e.type === "opportunity" && e.status === "new").length,
      week: allEvents.filter((e) => e.ts >= (opts.demo && latest ? new Date(Date.parse(latest) - 7 * 86400_000).toISOString() : week)).length,
    },
    series: {
      competitorMoves: series(["price_drop", "price_rise", "new_product", "out_of_stock", "back_in_stock", "removed"]),
      marginAlerts: series(["margin_alert", "cost_change", "supplier_unavailable"]),
    },
    brief: db.events({ types: ["brief"], limit: 1 })[0] ?? null,
    needsYou: needsYou.slice(0, 8),
    atRisk: atRisk.slice(0, 6),
    runs: db.runs(8),
    eventTypes: EVENT_TYPES,
  };
}
