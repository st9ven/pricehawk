/**
 * Any product page that publishes schema.org Product data.
 *
 * Stores do this for Google Shopping: WooCommerce, BigCommerce, Wix, Squarespace,
 * Magento, PrestaShop, Tiendanube, many custom stores and some marketplaces.
 * This is the universal fallback for a single product URL.
 */
import type { ProductSnapshot } from "../models.js";
import { Adapter, type AdapterInfo, decodeHtml, parsePrice, shortHash } from "./base.js";

const LDJSON_RE = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
const META_RE = /<meta\s+[^>]*?(?:property|name|itemprop)=["']([^"']+)["'][^>]*?>/gi;
const CONTENT_RE = /content=["']([^"']*)["']/i;
const TITLE_RE = /<title[^>]*>([\s\S]*?)<\/title>/i;

function* walk(node: any): Generator<any> {
  if (Array.isArray(node)) {
    for (const n of node) yield* walk(n);
  } else if (node && typeof node === "object") {
    yield node;
    for (const key of ["@graph", "mainEntity", "itemListElement"]) if (key in node) yield* walk(node[key]);
  }
}

const isProduct = (n: any) =>
  [n["@type"]].flat().some((t) => ["product", "productgroup"].includes(String(t).toLowerCase()));

function offersOf(n: any): any[] {
  if (n.offers == null && Array.isArray(n.hasVariant)) return n.hasVariant.flatMap(offersOf);
  if (Array.isArray(n.offers)) return n.offers;
  if (n.offers && typeof n.offers === "object") {
    return Array.isArray(n.offers.offers) ? [...n.offers.offers, n.offers] : [n.offers];
  }
  return [];
}

export function metaTags(html: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of html.matchAll(META_RE)) {
    const c = m[0].match(CONTENT_RE);
    const key = m[1].toLowerCase();
    if (c && !(key in out)) out[key] = decodeHtml(c[1]);
  }
  return out;
}

/** Extract a product from raw HTML using JSON-LD first, then OpenGraph meta tags. */
export function parseProductHtml(html: string, url: string): ProductSnapshot | null {
  for (const block of html.matchAll(LDJSON_RE)) {
    let data: any;
    try {
      data = JSON.parse(block[1].trim());
    } catch {
      continue;
    }
    for (const node of walk(data)) {
      if (!isProduct(node)) continue;
      const offers = offersOf(node);
      const prices: number[] = [];
      let available = offers.length === 0;
      let currency: string | null = null;
      let compare: number | null = null;
      for (const o of offers) {
        const p = parsePrice(o.price ?? o.lowPrice);
        if (p != null) prices.push(p);
        currency ??= o.priceCurrency ?? null;
        const avail = String(o.availability ?? "InStock").toLowerCase().replace(/\s/g, "");
        if (avail.includes("instock") || avail.includes("limitedavailability") || avail.includes("preorder")) available = true;
        for (const spec of [o.priceSpecification].flat().filter(Boolean)) {
          if (/strikethrough|list/i.test(String(spec.priceType ?? ""))) compare = parsePrice(spec.price);
        }
      }
      let image = node.image;
      if (Array.isArray(image)) image = image[0];
      if (image && typeof image === "object") image = image.url;
      const brand = typeof node.brand === "object" ? node.brand?.name : node.brand;
      const price = prices.length ? Math.min(...prices) : null;
      return {
        externalId: String(node.sku ?? node.productID ?? shortHash(url)),
        title: decodeHtml(String(node.name ?? "Untitled")),
        url,
        price,
        currency: currency ?? "USD",
        compareAt: compare && price && compare > price ? compare : null,
        available,
        image: image ?? null,
        vendor: brand ?? null,
        productType: typeof node.category === "string" ? node.category : null,
      };
    }
  }

  const meta = metaTags(html);
  const price = parsePrice(meta["product:price:amount"] ?? meta["og:price:amount"] ?? meta["price"]);
  if (price == null) return null;
  const availability = (meta["product:availability"] ?? meta["og:availability"] ?? "instock").toLowerCase();
  return {
    externalId: shortHash(url),
    title: decodeHtml(meta["og:title"] ?? html.match(TITLE_RE)?.[1]?.trim() ?? url),
    url,
    price,
    currency: meta["product:price:currency"] ?? meta["og:price:currency"] ?? "USD",
    available: !availability.includes("out"),
    image: meta["og:image"] ?? null,
  };
}

export const jsonLdInfo: AdapterInfo = {
  name: "jsonld",
  label: "Any store (schema.org)",
  status: "stable",
  supportsCatalog: false,
  supportsProduct: true,
  matches: () => false,
};

export class JsonLdAdapter extends Adapter {
  readonly info = jsonLdInfo;

  async fetchProduct(productUrl: string): Promise<ProductSnapshot> {
    const snap = parseProductHtml(await this.fetcher.text(productUrl), productUrl);
    if (!snap) throw new Error(`No product data found on ${productUrl}`);
    return snap;
  }
}
