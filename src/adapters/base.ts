/**
 * The adapter contract. One adapter = one platform or marketplace.
 *
 * To add a marketplace, copy docs/ADAPTER_TEMPLATE.ts, implement what the
 * platform supports and register it in src/adapters/index.ts.
 */
import type { Fetcher } from "../http.js";
import type { ProductSnapshot } from "../models.js";

export interface AdapterInfo {
  /** Short id stored with each store, e.g. "shopify". */
  name: string;
  /** Human label shown in the dashboard. */
  label: string;
  /** "stable" = covered by tests and expected to work. "experimental" = may break. */
  status: "stable" | "experimental";
  /** Can it list a whole store catalog? (used by the Spy) */
  supportsCatalog: boolean;
  /** Can it read one product page? (used by Margin Guard for supplier costs) */
  supportsProduct: boolean;
  /** Recognise a URL without fetching it (usually by domain). */
  matches(url: string): boolean;
}

export abstract class Adapter {
  constructor(protected fetcher: Fetcher) {}
  abstract readonly info: AdapterInfo;

  async fetchCatalog(_storeUrl: string): Promise<ProductSnapshot[]> {
    throw new Error(`${this.info.label} cannot list a store catalog`);
  }

  async fetchProduct(_productUrl: string): Promise<ProductSnapshot> {
    throw new Error(`${this.info.label} cannot read product pages`);
  }
}

/** Turn "1.299,00 €", "$1,299.00", "12.5" or 12.5 into a number. */
export function parsePrice(value: unknown): number | null {
  if (value == null || value === "") return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const m = String(value).match(/\d[\d.,\s ]*/);
  if (!m) return null;
  let s = m[0].replace(/[\s ]/g, "").replace(/[.,]+$/, "");
  if (s.includes(",") && s.includes(".")) {
    s = s.lastIndexOf(",") > s.lastIndexOf(".") ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  } else if (s.includes(",")) {
    const tail = s.slice(s.lastIndexOf(",") + 1);
    s = tail.length === 1 || tail.length === 2 ? `${s.slice(0, s.lastIndexOf(",")).replace(/,/g, "")}.${tail}` : s.replace(/,/g, "");
  } else if ((s.match(/\./g) || []).length > 1) {
    const i = s.lastIndexOf(".");
    s = `${s.slice(0, i).replace(/\./g, "")}.${s.slice(i + 1)}`;
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export function decodeHtml(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

export function shortHash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return h.toString(16);
}
