# Contributing to Pricehawk

Thanks for helping. Pricehawk gets better every time someone adds the marketplace they sell on, so most contributions are small and self-contained. Issues and pull requests in English or Spanish are both welcome.

## Five-minute setup

```bash
git clone https://github.com/st9ven/pricehawk && cd pricehawk
npm install
npm test          # unit tests, no network
npm run demo      # dashboard with sample data at http://localhost:5555
npm run dev -- doctor
```

`npm run dev -- <command>` runs any CLI command from source. Set `PRICEHAWK_HOME=/tmp/hawk` to keep your experiments away from your real data.

## Where things live

```
src/
  adapters/      one file per platform: how to read a catalog or a product page
  agents/        spy, marginGuard, scout, brief, planner (plain async functions)
  brain.ts       how agents ask Claude (Claude Code CLI, API, or off)
  db.ts          local JSON storage in ~/.pricehawk
  margin.ts      margin math (pure, heavily tested)
  server.ts      local dashboard API (127.0.0.1 only)
  cli.ts         the pricehawk command
dashboard/       index.html: the whole dashboard, no build step
tests/           vitest, with saved HTML/JSON fixtures instead of live requests
```

## Good first contributions

- **A new adapter** (Mercado Libre, Temu, Etsy, eBay, Shopee, WooCommerce catalogs…). Follow [docs/ADAPTERS.md](docs/ADAPTERS.md).
- **Fix an experimental adapter** when a site changes its layout. Save the new page as a fixture and make the test pass.
- **Alert channels**: email, Telegram, Slack, WhatsApp.
- **Translations** of the dashboard and README.

## Pull request checklist

- `npm test` and `npm run typecheck` pass.
- New parsing logic comes with a fixture in `tests/fixtures/` (trim it down and remove personal data).
- Adapters stay polite: use the shared `Fetcher`, no request floods, no captcha solving, no logging in to other people's accounts.
- Keep the user in control: agents suggest; they never change a store, buy or message anyone without an explicit action from the user.

## Code of conduct

Be kind, assume good intent and keep feedback about the code.
