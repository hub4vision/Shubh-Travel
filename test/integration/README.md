# Integration tests

End-to-end API tests. Run each against a **throw-away local server** (never the live site):

```
D=$(mktemp -d); PORT=3311 DB_FILE=$D/t.db DATA_DIR=$D node server/index.js > $D/app.log 2>&1 &
node test/integration/b2b-test.js http://localhost:3311
node test/integration/inv-test.js http://localhost:3311 $D/app.log
node test/integration/acct-test.js http://localhost:3311 $D
node test/integration/sec-test.js "$PWD" http://localhost:3311 $D      # use a fresh server (login rate limits)
node test/integration/dispatch-test.js http://localhost:3311 $D
```

- `live-test.js` needs two servers: one normal and one with `LIVE_LINK_LEAD_MIN=200` (usage line at the top of the file).
- `wa-test.js` needs the server started with `WHATSAPP_TOKEN=test-token WHATSAPP_PHONE_ID=PHONEID123 WHATSAPP_GRAPH_URL=http://localhost:<mockPort>`.
- Each prints PASS/FAIL lines and `ALL PASSED`. They use the local dev owner login (`owner` / `admin123`) and `@example.com` test users only.
