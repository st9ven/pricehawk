/**
 * Shopify stores.
 *
 * Nearly every Shopify storefront serves its public catalog at /products.json.
 * That makes Shopify the most reliable source Pricehawk has: no HTML parsing,
 * no headless browser, and it is the platform most DTC competitors run on.
 */
import { FetchError } from "../http.js";
import type { ProductSnapshot } from "../models.js";
import { Adapter, type AdapterInfo, parsePrice } from "./base.js";

const PAGE_SIZE = 250;
const MAX_PAGES = 40; // 10k products is plenty; guards against runaway pagination

export function baseUrl(url: string): string {
  const u = new URL(url.includes("://") ? url : `https://${url}`);
  return `${u.protocol}//${u.host}`;
}

interface ShopifyVariant {
  price?: string | number | null;
  compare_at_price?: string | number | null;
  available?: boolean;
}

export function snapshotFromShopify(prod: any, store: string, currency = "USD"): ProductSnapshot {
  const variants: ShopifyVariant[] = prod.variants ?? [];
  const priced = variants
    .map((v) => ({ v, price: parsePrice(v.price) }))
    .filter((x): x is { v: ShopifyVariant; price: number } => x.price != null);
  const cheapest = priced.sort((a, b) => a.price - b.price)[0];
  const price = cheapest?.price ?? null;
  let compareAt = cheapest ? parsePrice(cheapest.v.compare_at_price) : null;
  if (compareAt != null && price != null && compareAt <= price) compareAt = null;
  const available = variants.length ? variants.some((v) => v.available ?? true) : true;
  const images = prod.images ?? [];
  const image = (typeof images[0] === "string" ? images[0] : images[0]?.src) ?? prod.image?.src ?? null;
  const tags: string[] = Array.isArray(prod.tags)
    ? prod.tags
    : String(prod.tags ?? "")
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);
  return {
    externalId: String(prod.id ?? prod.handle),
    title: prod.title ?? prod.handle ?? "Untitled",
    url: `${store}/products/${prod.handle}`,
    price,
    currency,
    compareAt,
    available,
    image,
    vendor: prod.vendor ?? null,
    productType: prod.product_type || prod.type || null,
    tags,
    publishedAt: prod.published_at ?? prod.created_at ?? null,
  };
}

export const shopifyInfo: AdapterInfo = {
  name: "shopify",
  label: "Shopify",
  status: "stable",
  supportsCatalog: true,
  supportsProduct: true,
  matches: (url) => url.includes(".myshopify.com"),
};

export class ShopifyAdapter extends Adapter {
  readonly info = shopifyInfo;

  /** Probe a URL to see whether it is a Shopify storefront. */
  async detect(url: string): Promise<boolean> {
    try {
      const data = await this.fetcher.json(`${baseUrl(url)}/products.json?limit=1`);
      return Array.isArray(data?.products);
    } catch {
      return false;
    }
  }

  async currency(store: string): Promise<string> {
    try {
      const cart = await this.fetcher.json(`${store}/cart.js`);
      return cart?.currency || "USD";
    } catch (e) {
      if (e instanceof FetchError) return "USD";
      throw e;
    }
  }

  async fetchCatalog(storeUrl: string): Promise<ProductSnapshot[]> {
    const store = baseUrl(storeUrl);
    const currency = await this.currency(store);
    const out: ProductSnapshot[] = [];
    for (let page = 1; page <= MAX_PAGES; page++) {
      const data = await this.fetcher.json(`${store}/products.json?limit=${PAGE_SIZE}&page=${page}`);
      const products: any[] = data?.products ?? [];
      out.push(...products.map((p) => snapshotFromShopify(p, store, currency)));
      if (products.length < PAGE_SIZE) break;
    }
    return out;
  }

  async fetchProduct(productUrl: string): Promise<ProductSnapshot> {
    const store = baseUrl(productUrl);
    const handle = new URL(productUrl).pathname.split("/products/")[1]?.split("/")[0];
    if (!handle) throw new Error("Not a Shopify product URL");
    // The .js endpoint reports prices in cents and per-variant availability.
    const data = await this.fetcher.json(`${store}/products/${handle}.js`);
    const prod = {
      ...data,
      variants: (data.variants ?? []).map((v: any) => ({
        price: (v.price ?? 0) / 100,
        compare_at_price: v.compare_at_price ? v.compare_at_price / 100 : null,
        available: v.available ?? true,
      })),
    };
    return snapshotFromShopify(prod, store, await this.currency(store));
  }
}
