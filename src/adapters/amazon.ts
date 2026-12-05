/**
 * Amazon product pages (experimental).
 *
 * Amazon actively blocks scrapers. Expect occasional checks from a home
 * connection to work and checks from servers to fail. Sellers who need reliable
 * Amazon data can plug the official SP-API / Creators API in here.
 */
import type { ProductSnapshot } from "../models.js";
import { Adapter, type AdapterInfo, decodeHtml, parsePrice } from "./base.js";
import { metaTags } from "./jsonld.js";

const ASIN_RE = /\/(?:dp|gp\/product|gp\/aw\/d)\/([A-Z0-9]{10})/;
const CORE_PRICE_RE =
  /id="(?:corePrice_feature_div|corePriceDisplay_desktop_feature_div|apex_desktop)"[\s\S]*?<span class="a-offscreen">([^<]+)<\/span>/;
const ANY_PRICE_RE = /<span class="a-offscreen">([^<]+)<\/span>/;
const LIST_PRICE_RE = /(?:List Price|Typical price)[^<]*<\/span>[\s\S]*?<span class="a-offscreen">([^<]+)<\/span>/;
const TITLE_RE = /id="productTitle"[^>]*>([\s\S]*?)<\/span>/;
const UNAVAILABLE = ["currently unavailable", "out of stock", "no disponible"];
const SYMBOLS: [string, string][] = [
  ["MX$", "MXN"], ["R$", "BRL"], ["C$", "CAD"], ["A$", "AUD"], ["€", "EUR"], ["£", "GBP"], ["¥", "JPY"], ["$", "USD"],
];

export function parseAmazon(html: string, url: string): ProductSnapshot {
  if (html.slice(0, 5000).toLowerCase().includes("captcha") && !html.includes("productTitle")) {
    throw new Error("Amazon showed a captcha. Try again later or set the price manually.");
  }
  const m = html.match(CORE_PRICE_RE) ?? html.match(ANY_PRICE_RE);
  if (!m) throw new Error("Could not find a price on this Amazon page.");
  const raw = decodeHtml(m[1]).trim();
  const price = parsePrice(raw);
  const lp = html.match(LIST_PRICE_RE);
  const compare = lp ? parsePrice(decodeHtml(lp[1])) : null;
  const meta = metaTags(html);
  const lowered = html.toLowerCase();
  return {
    externalId: url.match(ASIN_RE)?.[1] ?? url,
    title: decodeHtml(html.match(TITLE_RE)?.[1]?.trim() ?? meta["og:title"] ?? "Amazon item"),
    url,
    price,
    currency: SYMBOLS.find(([s]) => raw.includes(s))?.[1] ?? "USD",
    compareAt: compare && price && compare > price ? compare : null,
    available: !UNAVAILABLE.some((h) => lowered.includes(h)),
    image: meta["og:image"] ?? null,
  };
}

export const amazonInfo: AdapterInfo = {
  name: "amazon",
  label: "Amazon",
  status: "experimental",
  supportsCatalog: false,
  supportsProduct: true,
  matches: (url) => {
    const host = new URL(url).host;
    return /(^|\.)amazon\./.test(host) || host.startsWith("amzn.");
  },
};

export class AmazonAdapter extends Adapter {
  readonly info = amazonInfo;

  async fetchProduct(productUrl: string): Promise<ProductSnapshot> {
    return parseAmazon(await this.fetcher.text(productUrl), productUrl);
  }
}
