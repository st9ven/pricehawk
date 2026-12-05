import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseAliExpress } from "../src/adapters/aliexpress.js";
import { parseAmazon } from "../src/adapters/amazon.js";
import { parsePrice } from "../src/adapters/base.js";
import { parseProductHtml } from "../src/adapters/jsonld.js";
import { snapshotFromShopify } from "../src/adapters/shopify.js";

const fixture = (name: string) => readFileSync(join(__dirname, "fixtures", name), "utf8");

describe("parsePrice", () => {
  it.each([
    ["$1,299.00", 1299],
    ["1.299,00 €", 1299],
    ["12,50", 12.5],
    ["US $3.42", 3.42],
    ["R$ 89,90", 89.9],
    ["1,299", 1299],
    [19.99, 19.99],
    ["", null],
    ["free", null],
  ])("%s -> %s", (input, out) => expect(parsePrice(input)).toBe(out));
});

describe("shopify", () => {
  const data = JSON.parse(fixture("shopify-products.json"));
  const snaps = data.products.map((p: any) => snapshotFromShopify(p, "https://shop.example", "USD"));

  it("uses the cheapest variant and its compare-at price", () => {
    expect(snaps[0]).toMatchObject({ title: "Pet Water Fountain 2L", price: 34.99, compareAt: 49.99, available: true });
    expect(snaps[0].url).toBe("https://shop.example/products/pet-water-fountain");
  });

  it("marks a product sold out when every variant is unavailable", () => {
    expect(snaps[1].available).toBe(false);
  });

  it("drops a compare-at price that is not above the price", () => {
    expect(snaps[1].compareAt).toBeNull();
  });
});

describe("schema.org product pages", () => {
  it("reads JSON-LD with an @graph and AggregateOffer", () => {
    const snap = parseProductHtml(fixture("woocommerce-product.html"), "https://store.example/p/1");
    expect(snap).toMatchObject({ title: "Orthopedic Dog Bed", price: 79, currency: "EUR", available: true, vendor: "Snooze" });
  });

  it("falls back to OpenGraph price tags", () => {
    const html = `<html><head><meta property="og:title" content="Lick Mat &amp; Spatula"><meta property="product:price:amount" content="14.50"><meta property="product:price:currency" content="GBP"><meta property="product:availability" content="out of stock"></head></html>`;
    expect(parseProductHtml(html, "https://x.example/a")).toMatchObject({ title: "Lick Mat & Spatula", price: 14.5, currency: "GBP", available: false });
  });

  it("returns null when there is no product data", () => {
    expect(parseProductHtml("<html><title>Blog</title></html>", "https://x.example")).toBeNull();
  });
});

describe("aliexpress", () => {
  it("reads the activity price and stock", () => {
    const snap = parseAliExpress(fixture("aliexpress-item.html"), "https://www.aliexpress.com/item/1005006123456789.html");
    expect(snap).toMatchObject({ externalId: "1005006123456789", price: 11.42, currency: "USD", available: true });
    expect(snap.title).toBe("Pet Water Fountain 2L Stainless Steel Automatic Cat Dog Drinker");
  });

  it("explains a captcha instead of returning a wrong price", () => {
    expect(() => parseAliExpress("<html><body>Please slide to verify (captcha)</body></html>", "https://www.aliexpress.com/item/1.html")).toThrow(/captcha/);
  });
});

describe("amazon", () => {
  it("reads the core price, list price and ASIN", () => {
    const snap = parseAmazon(fixture("amazon-product.html"), "https://www.amazon.com/dp/B0ABCDE123");
    expect(snap).toMatchObject({ externalId: "B0ABCDE123", price: 29.99, compareAt: 39.99, currency: "USD", available: true });
    expect(snap.title).toBe("No-Pull Dog Harness, Reflective");
  });
});
