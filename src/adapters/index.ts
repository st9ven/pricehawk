/** Adapter registry. Add your marketplace here. */
import type { Fetcher } from "../http.js";
import { AliExpressAdapter, aliExpressInfo } from "./aliexpress.js";
import { AmazonAdapter, amazonInfo } from "./amazon.js";
import type { Adapter, AdapterInfo } from "./base.js";
import { JsonLdAdapter, jsonLdInfo } from "./jsonld.js";
import { ShopifyAdapter, shopifyInfo } from "./shopify.js";

type AdapterCtor = new (f: Fetcher) => Adapter;

/** Order matters: domain-specific adapters first, the generic fallback last. */
export const ADAPTERS: { info: AdapterInfo; ctor: AdapterCtor }[] = [
  { info: aliExpressInfo, ctor: AliExpressAdapter },
  { info: amazonInfo, ctor: AmazonAdapter },
  { info: shopifyInfo, ctor: ShopifyAdapter },
  { info: jsonLdInfo, ctor: JsonLdAdapter },
];

export function byName(name: string, fetcher: Fetcher): Adapter {
  const hit = ADAPTERS.find((a) => a.info.name === name);
  if (!hit) throw new Error(`Unknown adapter: ${name}`);
  return new hit.ctor(fetcher);
}

/** Pick the best adapter for a single product URL. */
export async function forProduct(url: string, fetcher: Fetcher): Promise<Adapter> {
  const hit = ADAPTERS.find((a) => safeMatch(a.info, url));
  if (hit) return new hit.ctor(fetcher);
  if (url.includes("/products/")) {
    const shopify = new ShopifyAdapter(fetcher);
    if (await shopify.detect(url)) return shopify;
  }
  return new JsonLdAdapter(fetcher);
}

/** Pick an adapter that can list a whole store catalog. */
export async function forStore(url: string, fetcher: Fetcher): Promise<Adapter> {
  const hit = ADAPTERS.find((a) => a.info.supportsCatalog && safeMatch(a.info, url));
  if (hit) return new hit.ctor(fetcher);
  const shopify = new ShopifyAdapter(fetcher);
  if (await shopify.detect(url)) return shopify;
  throw new Error(
    "Pricehawk can't list this store's catalog yet. Shopify stores work out of the box; for other " +
      "platforms add single products to the watchlist, or contribute an adapter (docs/ADAPTERS.md).",
  );
}

function safeMatch(info: AdapterInfo, url: string): boolean {
  try {
    return info.matches(url);
  } catch {
    return false;
  }
}
