# csharp/bin-linux

`ShubhTravel.Core` — the compiled C# business-logic engine (fare engine + validation) published as a
**self-contained single-file Linux x64 binary** (.NET 8 runtime bundled; no .NET install needed on the host).

This file is committed on purpose: Render's Node environment has no .NET SDK, so the server runs this
prebuilt binary as its C# worker. Node talks to it over newline-delimited JSON on stdin/stdout
(`server/corebridge.js`).

## Enable on the server
Set these env vars on the Render service:

- `USE_CORE=1`
- `CORE_CMD=/opt/render/project/src/csharp/bin-linux/ShubhTravel.Core`

With `USE_CORE` unset (the default) the server uses the JavaScript engine (`server/fare.js`). If the binary
fails to start or stops answering, the server **automatically falls back to JavaScript**, so the site never
goes down. `GET /api/config` reports `"engine":"core"` when the binary is live, `"engine":"js"` otherwise.

The two engines are kept byte-for-byte identical by `csharp/parity.js` (1697 checks).

## Rebuild
```
scripts/build-core.sh linux      # needs the .NET 8 SDK; outputs here
```
Commit the regenerated binary. The executable bit must be preserved (`git add --chmod=+x`).
