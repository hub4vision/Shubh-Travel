# Shubh-Travel – working notes for Claude

Cab booking site for Shubh Collection (brand Shubh-Travel), Delhi NCR. Live: https://www.shubh-travel.com (Render custom domain; shubh-travel.com and shubh-travel.onrender.com redirect there, except `/api` and `/gps` which still answer on onrender.com)

## Always
- **Update `PROJECT_PLAN.md`** (status table, open items, change log) after every change you ship.
- Run `npm run build` after any change in `public/js/` and commit `public/dist/app.min.js` – production serves only this minified bundle (the readable `/js/*` files return 404 there).
- Run the full regression with `node test/run-all.js` (12 suites, every trip type) before deploying.
- Bump the service-worker cache version in `public/sw.js` (`shubh-travel-vNN`) whenever any file in `public/` changes; add new JS files to its `SHELL` list.
- Run `npm test` (unit) before committing; run the integration tests in `test/integration/` when touching server logic (see `test/integration/README.md`).
- Commit messages end with the Co-Authored-By line; push to `main`; then deploy (skill: `deploy-shubh-travel`).
- Never commit `docs/` (git-ignored: private logins in `docs/ACCESS.md`, demo tools in `docs/tools/`), `.env`, or `data/`.
- Never type the owner's real passwords; never make payments – the owner does that.
- Images: only free-licence (CC BY / CC BY-SA / CC0) or the owner's own photos, with credits (`public/img/*/credits.json`). Never copy competitor images (WTi, Triveni…) or remove their logos.

## Layout
- `server/` – `index.js` (API, auth, payments, invoices, live links), `fare.js` (fare engine), `config.js` (rate card, routes, business, UPI), `db.js`, `security.js`, `notify.js`, `geo.js`, `validate.js`.
- `public/` – SPA: `js/app.js` (router), `core.js`, `pages.js` (home, fleet, fares, invoice, route gallery), `booking.js`, `account.js`, `company.js`, `admin.js`, `live.js`, `pay.js`, `chat.js` (automatic help chat), `css/app.css`, `img/routes`, `img/car`.
- Prices in `server/config.js` **include GST** (`pricesIncludeGst: true`); the invoice splits taxable value + GST.

## Run locally
```
PORT=3000 node server/index.js        # owner login: owner / admin123 (local dev only)
```
Use a throw-away DB for tests: `DB_FILE=<tmp>/t.db DATA_DIR=<tmp> PORT=3311 node server/index.js`.

## Deploy
Render free plan, **auto-deploy on commit** via the Render GitHub App + the owner's GitHub deploy credential (Render → Account settings → Git Deployment Credentials) (pushing to `main` deploys; Manual Deploy → Deploy latest commit also works). The GitHub repo is currently **public** (23 Nov 2026): while private, Render deploys failed intermittently with "unable to access your GitHub repository" because the Render account had no permanent GitHub credential. Never commit secrets – the source is visible. Each deploy wipes data → re-seed the demo with `node docs/tools/seed-live.js https://shubh-travel.onrender.com`.
