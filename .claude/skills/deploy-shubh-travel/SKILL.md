---
name: deploy-shubh-travel
description: Test, commit, push and deploy the Shubh-Travel site to Render, then verify it is live and re-seed the demo. Use after any change to the Shubh-Travel app or when the user asks to deploy / publish / make it live.
---

# Deploy Shubh-Travel

1. **Cache:** if anything in `public/` changed, bump `shubh-travel-vNN` in `public/sw.js` (and add new JS files to `SHELL`).
2. **Build & test:** `npm run build` (minified bundle in `public/dist/`, commit it), then `node test/run-all.js` must print ALL SUITES PASSED. `npm test` alone runs the unit tests. For server changes also run the matching file in `test/integration/` against a throw-away local server (see `test/integration/README.md`).
3. **Commit & push:** `git add -A && git commit -m "<what changed>" && git push origin main` (end the message with the Co-Authored-By line). Never commit `docs/`, `.env`, `data/`.
4. **Deploy:** pushing to `main` auto-deploys (Render GitHub App). To redeploy without a commit: `https://dashboard.render.com/web/srv-dc19q37f3r2c73c3dbrg` → **Manual Deploy** → **Deploy latest commit**. The owner is signed in there; never enter credentials. The repo is private: if Render shows "unable to access your GitHub repository", the owner must give the Render GitHub App access (GitHub → Settings → Applications → Installed GitHub Apps → Render → Configure → add Shubh-Travel) **and** Render → Account settings → Git Deployment Credentials must include GitHub. Always confirm the deploy's status on the Render deploys page – the old build keeps serving when a deploy fails, so curl checks alone can't tell.
5. **Wait until live:** poll a file that changed, e.g.
   `for i in $(seq 1 40); do curl -s https://shubh-travel.onrender.com/<changed-file> | grep -q "<new text>" && break; sleep 10; done`
   (free plan: first request after sleep takes ~50 s).
6. **Re-seed demo data** (each deploy wipes the database): `node docs/tools/seed-live.js https://shubh-travel.onrender.com` → expect `login by mobile 200`.
7. **Verify** the changed page in the browser pane (reload; hash navigation alone doesn't reload JS) and, for fare changes, a live `POST /api/quote`.
8. **Update `PROJECT_PLAN.md`** (status + change log) and commit it.
