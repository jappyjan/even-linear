---
name: verify
description: Build, launch, and drive AgentLens in the headless glasses simulator to verify changes end-to-end with screenshots.
---

# Verifying AgentLens changes

The surface is the glasses display, driven through the official simulator's
HTTP automation API. No hardware needed.

## Recipe that works (headless Linux container)

1. `npm install`, then `npm run build` for the typecheck; runtime uses the dev server.
2. The simulator is a native binary needing WebKitGTK:
   `apt-get update && apt-get install -y libwebkit2gtk-4.1-0`
   (run `apt-get update` first — stale indexes 404).
3. Start a mock Linear GraphQL server on `127.0.0.1:8787` (plain node http,
   CORS `*` + OPTIONS preflight, dispatch on the operation name parsed from
   the query text — every document in `src/linear/queries.ts` has a unique
   one). Return `{ data: ... }` shaped like `src/linear/types.ts`.
4. `npm run dev` in the background (port 5173).
5. Launch (the npm `.bin` shim may be missing — use the platform binary):
   ```sh
   xvfb-run -a node_modules/@evenrealities/sim-linux-x64/bin/evenhub-simulator \
     'http://localhost:5173/?linearKey=lin_api_mock&gqlUrl=http://127.0.0.1:8787/graphql' \
     --automation-port 9898
   ```
   `?linearKey=` (any value) skips the setup page; `?gqlUrl=` points
   `src/linear/gql.ts` at the mock. Both are dev-build-only.
6. Wait ~12 s, then `GET http://127.0.0.1:9898/api/ping` → `pong`.

## Driving

- `POST /api/input` body `{"action":"up"|"down"|"click"|"double_click"}` —
  wait ~1.2 s between inputs; screens remount on navigation.
- `GET /api/screenshot/glasses` → 576×288 PNG of the framebuffer (read it
  visually — text is rendered, not extractable).
- `GET /api/console?since_id=N` → webview console incl. `[fetch]` failures.
- Give the mock a `GET /__log` endpoint returning the operation-name log —
  it's the only way to assert which queries the app actually issued.

## Gotchas

- `pkill -f <pattern>` kills your own shell (the pattern is in its command
  line). Kill by PID from `pgrep -a node` / `pgrep -f sim-linux-x64/bin`.
- List selection resets to the top row after every remount/back.
- Nav map to orient screenshots: home → inbox | my issues | ★ favorites |
  views | projects → issue list → issue chats → thread.
