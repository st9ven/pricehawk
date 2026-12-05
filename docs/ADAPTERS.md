# Writing an adapter

An adapter teaches Pricehawk to read one platform or marketplace. It can do one or both of:

- **`fetchCatalog(storeUrl)`**: list every product in a store. The **Spy** uses this to watch competitors.
- **`fetchProduct(productUrl)`**: read one product page. **Margin Guard** uses this for supplier prices.

Both return `ProductSnapshot` objects (see `src/models.ts`): id, title, url, lowest price, currency, compare-at price, availability, image.

## Steps

1. Copy [`ADAPTER_TEMPLATE.ts`](ADAPTER_TEMPLATE.ts) to `src/adapters/<platform>.ts`.
2. Keep parsing in a **pure function** (`parseX(html, url)`) so it can be tested without the network.
3. Register it in `src/adapters/index.ts`, before the generic `jsonld` fallback.
4. Save a real page as `tests/fixtures/<platform>-*.html` (trim it and remove personal data) and add tests in `tests/adapters.test.ts`.
5. Mark it `status: "experimental"` until it has worked for a few weeks.

## Before you scrape, look for structure

In order of preference:

1. **A public JSON endpoint** (like Shopify's `/products.json`), or an **official API** the user can add a key for.
2. **schema.org JSON-LD** in the page. If the site has it, the generic adapter may already work. Try `pricehawk watch <url> --sell 10` first.
3. **Data embedded in a `<script>`** (`window.__INITIAL_STATE__`, `runParams`…).
4. HTML patterns, as a last resort.

## Rules

- Use the shared `Fetcher`: it rate-limits per host and retries politely.
- Fail loudly with a clear message ("AliExpress showed a captcha…") rather than return a wrong price.
- Don't bypass captchas or logins, and respect each site's terms.
