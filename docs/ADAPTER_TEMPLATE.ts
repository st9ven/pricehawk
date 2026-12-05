/**
 * <Platform> adapter. Copy to src/adapters/<platform>.ts and register it in src/adapters/index.ts.
 */
import type { ProductSnapshot } from "../models.js";
import { Adapter, type AdapterInfo, parsePrice } from "./base.js";
import { metaTags } from "./jsonld.js";

/** Pure parser: easy to test with a saved page in tests/fixtures/. */
export function parsePlatform(html: string, url: string): ProductSnapshot {
  const meta = metaTags(html);
  const price = parsePrice(html.match(/"price"\s*:\s*"?([\d.,]+)/)?.[1]);
  if (price == null) throw new Error("Could not find a price on this <Platform> page.");
  return {
    externalId: url,
    title: meta["og:title"] ?? "Untitled",
    url,
    price,
    currency: "USD",
    available: true,
    image: meta["og:image"] ?? null,
  };
}

export const platformInfo: AdapterInfo = {
  name: "platform",
  label: "<Platform>",
  status: "experimental",
  supportsCatalog: false,
  supportsProduct: true,
  matches: (url) => new URL(url).host.endsWith("platform.example"),
};

export class PlatformAdapter extends Adapter {
  readonly info = platformInfo;

  async fetchProduct(productUrl: string): Promise<ProductSnapshot> {
    return parsePlatform(await this.fetcher.text(productUrl), productUrl);
  }

  // Implement if the platform can list a whole store:
  // async fetchCatalog(storeUrl: string): Promise<ProductSnapshot[]> { ... }
}
