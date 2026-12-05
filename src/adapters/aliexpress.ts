/**
 * AliExpress product pages (experimental).
 *
 * AliExpress changes its page format often and may show a captcha to automated
 * traffic. This adapter tries several known data shapes and fails loudly when
 * none match, so the seller sees "couldn't read price" instead of a wrong number.
 * Improving it is a great first contribution.
 */
import type { ProductSnapshot } from "../models.js";
import { Adapter, type AdapterInfo, parsePrice } from "./base.js";
import { metaTags, parseProductHtml } from "./jsonld.js";

const ITEM_ID_RE = /\/item\/(\d+)/;
// JSON fragments seen in AliExpress pages over time, most specific first.
const PRICE_PATTERNS = [
  /"minActivityAmount"\s*:\s*\{[^}]*?"value"\s*:\s*([\d.]+)/,
  /"skuActivityAmount"\s*:\s*\{[^}]*?"value"\s*:\s*([\d.]+)/,
  /"minAmount"\s*:\s*\{[^}]*?"value"\s*:\s*([\d.]+)/,
  /"skuAmount"\s*:\s*\{[^}]*?"value"\s*:\s*([\d.]+)/,
  /"formatedActivityPrice"\s*:\s*"([^"]+)"/,
  /"formatedPrice"\s*:\s*"([^"]+)"/,
];
const CURRENCY_RE = /"currency(?:Code)?"\s*:\s*"([A-Z]{3})"/;
const STOCK_RE = /"totalAvailQuantity"\s*:\s*(\d+)/;
const CAPTCHA_HINTS = ["captcha", "punish", "x5secdata", "slide to verify"];

export function parseAliExpress(html: string, url: string): ProductSnapshot {
  const head = html.slice(0, 20000).toLowerCase();
  if (CAPTCHA_HINTS.some((h) => head.includes(h)) && !html.includes("minActivityAmount")) {
    throw new Error("AliExpress showed a captcha. Try again later or set the cost manually.");
  }
  const itemId = url.match(ITEM_ID_RE)?.[1] ?? url;
  let price: number | null = null;
  for (const pat of PRICE_PATTERNS) {
    const hit = html.match(pat);
    if (hit && (price = parsePrice(hit[1]))) break;
  }
  if (price == null) {
    const snap = parseProductHtml(html, url);
    if (snap?.price) return { ...snap, externalId: itemId };
    throw new Error("Could not find a price on this AliExpress page (the layout may have changed).");
  }
  const meta = metaTags(html);
  const stock = html.match(STOCK_RE);
  return {
    externalId: itemId,
    title: (meta["og:title"] ?? "AliExpress item").replace(/\s*-\s*AliExpress.*$/i, "").trim(),
    url,
    price,
    currency: html.match(CURRENCY_RE)?.[1] ?? "USD",
    available: stock ? Number(stock[1]) > 0 : true,
    image: meta["og:image"] ?? null,
  };
}

export const aliExpressInfo: AdapterInfo = {
  name: "aliexpress",
  label: "AliExpress",
  status: "experimental",
  supportsCatalog: false,
  supportsProduct: true,
  matches: (url) => /(^|\.)aliexpress\./.test(new URL(url).host),
};

export class AliExpressAdapter extends Adapter {
  readonly info = aliExpressInfo;

  async fetchProduct(productUrl: string): Promise<ProductSnapshot> {
    return parseAliExpress(await this.fetcher.text(productUrl), productUrl);
  }
}
