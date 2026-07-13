# AgentLens

Linear tickets — and especially **AI-agent chat threads** — on Even Realities **G2** smart glasses.

AgentLens is an [Even Hub](https://hub.evenrealities.com) app: a TypeScript web app that runs
in a WebView inside the Even Realities phone app and renders to the glasses over BLE. The
glasses are the product; the phone page exists only for configuration.

## What you can do from the glasses

- **Navigate like Linear** — a home menu with **Inbox**, **My Issues**, your ★ favorites, **Views** (custom views defined in Linear) and **Projects**; every list shows issues + state, an issue opens its agent chats (latest first), a chat opens the live thread
- **Inbox** — agent sessions across the workspace, the ones *waiting on your input* pinned on top (`?`)
- **Read agent threads** — the full activity stream (your prompts, agent responses, actions, questions, errors), paginated, live-updating while the session runs
- **Reply into a thread** — voice dictation (Deepgram streaming STT), canned quick replies, or one-click answers when the agent asks a multiple-choice question
- **Stop an agent**, retry failed sends
- **Issue actions** — change workflow status, dictate a comment, read the description
- **Delegate** — start a new agent session on an issue and watch it live
- **Phone fallback** — long replies can be typed on the phone page and sent into the selected thread

### Gestures (temple touchpad or R1 ring)

| Gesture | Meaning |
|---|---|
| swipe up / down | move list selection · page through text |
| tap | confirm / open / reply |
| double-tap | back · at home: exit dialog |

### Navigation map

```
Home ─┬─ Inbox ───────────────── pick session ──→ Thread
      ├─ My Issues ──┐
      ├─ ★ favorites ┼─ pick issue ──→ Issue chats ─┬─ pick chat ──→ Thread ──→ reply menu
      ├─ Views… ─────┤   (latest first)             ├─ + new agent session
      └─ Projects… ──┘                              └─ More… (description · status · comment)
```

## Setup

1. `npm install`
2. **Linear API key** — Linear → Settings → Security & Access → *New API key*.
   A personal key is right for this app (single user). Restrict it to your team if you like.
3. **Deepgram API key** (for dictation) — [console.deepgram.com](https://console.deepgram.com), the free tier is plenty. Without it everything except voice dictation still works.
4. Open the app, paste both keys into the phone settings page.

## ⚠️ Before relying on replies: run the M0 spike

Reading agent threads uses Linear's public API. **Writing into them** uses two mutations that
exist on Linear's production schema but are tagged `[Internal]` (`agentActivityCreatePrompt`,
`agentSessionCreate`) — they are what Linear's own UI uses, but they are not part of the public
contract and may be gated or changed. Verify them against **a throwaway test issue** first:

```bash
export LINEAR_API_KEY=lin_api_...
npm run spike -- --list                          # find an agent session id
npm run spike -- --session <id>                  # dump its thread
npm run spike -- --session <id> --send "hello"   # TEST 1: the primary write path
npm run spike -- --session <id> --comment "hi"   # TEST 2: the threaded-comment fallback
npm run spike -- --agents                        # list delegable agents
npm run spike -- --delegate <appUserId> --issue <issueId>   # TEST delegation
```

After each write, check the Linear web UI: did the message land **inside the agent thread**,
and did the agent react? The app tries the primary path first and falls back to threaded
comments automatically (`src/linear/promptWrite.ts`), so it stays useful either way — the
spike tells you which mode you're in.

## Development

```bash
npm run dev                 # vite dev server
npm run simulate            # official glasses simulator against localhost:5173
npm run build               # typecheck + production bundle
npm run pack                # build + package agentlens.ehpk for QR sideload
```

Dev conveniences (dev builds only): `http://localhost:5173/?linearKey=lin_api_...&sttKey=...`
prefills config, and `&gqlUrl=http://127.0.0.1:8787/graphql` points the Linear client at a
mock GraphQL server for offline/simulator testing. The simulator supports
`--automation-port 9898` for scripted input + glasses screenshots.

On-device: enable Developer Mode at [hub.evenrealities.com](https://hub.evenrealities.com),
run `npm run pack`, upload/scan the QR from the Even app's Developer Center.

## Architecture

```
src/
  main.ts               boot: bridge detect → config → phone UI → glasses UI
  env.ts                Even-App bridge detection (3s timeout → phone-only mode)
  config/store.ts       typed config via bridge KV (browser localStorage fallback)
  config/phoneUi.ts     phone settings page + long-form compose fallback
  linear/gql.ts         graphql-over-fetch, rate-limit aware (no @linear/sdk — see below)
  linear/queries.ts     all GraphQL documents, schema-verified
  linear/api.ts         typed query wrappers
  linear/promptWrite.ts write path w/ automatic [Internal]-mutation → comment fallback
  linear/sendQueue.ts   optimistic sends + retry + reconciliation
  poll/                 token-bucket budget (2 500 req/h key limit) + priority scheduler
  stt/                  pluggable STT engine; Deepgram WS streaming impl; glasses-mic plumbing
  state/                disposable entity cache + background snapshot (nav + draft only)
  ui/router.ts          screen stack, single onEvenHubEvent dispatch
  ui/containers.ts      SDK container helpers (serialized BLE calls, timeouts, limits)
  ui/markdown.ts        lossy markdown → glasses text; elicitation option parsing
  ui/paginate.ts        pixel-accurate pagination via @evenrealities/pretext
  ui/screens/           home · sessionInbox · issueList (my/view/project) ·
                        viewsList · projectsList · issueChats · issueActions ·
                        threadView · replyMenu · dictation · quickReplies ·
                        elicitation · statusChange · delegate · textPages
spikes/
  linear-mutations.ts   M0 verification script (see above)
  linear-views.ts       read-only check of views/projects/favorites queries
```

Design notes:

- **No `@linear/sdk`**: the internal mutations need raw GraphQL anyway, ~10 documents total,
  and the WebView bundle stays small. CORS is open on `api.linear.app` (verified).
- **Polling, no webhooks**: Linear offers no user-side webhook for agent activity, and
  GraphQL subscriptions are undocumented. The scheduler polls the open thread every 4 s
  (2 s for 30 s after you send), issue chats every 15 s, the session sweep every 30 s,
  the visible issue list every 60 s and the views/projects/favorites nav every 5 min —
  ~1 300 req/h worst case against the 2 500 req/h key limit, with a 20 % reserve and
  exponential backoff on `RATELIMITED`. Only the visible screen's poll tasks run.
- **Custom views**: issue lists for a view use `CustomView.issues` (server-side filter
  resolution). If that field is ever gated, `fetchViewIssues` transparently falls back to
  fetching the view's `filterData` and passing it as an `IssueFilter`. Verify with
  `npm run spike:views -- --view-issues <id>`.
- **Background survival**: the Even App migrates the WebView to a headless instance when the
  phone locks. Snapshots save *navigation + unsent dictation draft only* — data is
  refetched via `updatedAt` cursors. Drafts are additionally written through to persistent
  storage the moment recording stops.
- **Display constraints** (G2): 576×288, 16-shade green, ~450 chars/screen, max 1 000 chars
  per container create / 2 000 per in-place update, no fonts/colors/animations. Thread text
  updates use flicker-free `textContainerUpgrade`; full rebuilds happen only on navigation.

## Status / roadmap

- [x] Boots + renders in the official simulator (`evenhub-simulator`, automation-verified)
- [ ] M0 spike against a real workspace (needs your API key) → confirms write mode
- [ ] On-device QR sideload pass (mic streaming, phone-locked polling, battery)
- [ ] Store submission (privacy policy URL required for the mic + network permissions)
