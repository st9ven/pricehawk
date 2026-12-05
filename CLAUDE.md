# Pricehawk

Open-source AI crew for e-commerce sellers (TypeScript, Node 18+). See README.md for the product and CONTRIBUTING.md for the code layout.

## When the user asks to "set up Pricehawk" (or "configura Pricehawk")

Run the setup for them with the CLI, conversationally. Don't make them edit files.

1. `npm install` (first time only), then use `npx tsx src/cli.ts <command>` for every step.
2. Ask, briefly and together: what they sell or want to sell, their currency, the language for briefs, and their minimum acceptable margin. Save with
   `npx tsx src/cli.ts config niche="..." currency=USD language=en minMarginPct=25`.
3. Ask for 2 to 5 competitor store URLs. Add each with `npx tsx src/cli.ts add-store <url>`. If a store is not Shopify, explain that its catalog can't be listed yet and offer to watch individual products instead.
4. Ask for products to guard: a supplier link (or a cost) and their sell price, plus shipping and ad cost per sale if they know them. Add each with
   `npx tsx src/cli.ts watch <supplier-url> --sell <price> --shipping <n> --ad <n>` (use `--cost <n> --name "<name>"` when there is no link).
   No store yet is fine: these are "what if I sold this" numbers.
5. Run `npx tsx src/cli.ts check` once and summarise what happened in plain words.
6. Tell them to keep the crew running with `npx tsx src/cli.ts run` (dashboard at http://localhost:5555).

If something fails (captcha, blocked site), say what happened and offer the manual alternative (`--cost`).

## Working on the code

- `npm test` (vitest, no network) and `npm run typecheck` must pass.
- Parsers are pure functions tested against fixtures in `tests/fixtures/`.
- Agents suggest; they never change a store, buy or message anyone.
- Keep the dashboard a single dependency-free `dashboard/index.html`.
