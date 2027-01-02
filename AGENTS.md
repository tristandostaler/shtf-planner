# Notes for coding agents

Ready is a self-hosted emergency-preparedness planner: an Express + SQLite server, a React (Vite) client,
and a DeepSeek-powered assistant that can read and change every part of the plan. It runs standalone
(`npm start`) and as a Home Assistant app (the `ready/` folder). See `README.md` for the user-facing picture.

## Branches and pushing

- **Always push finished work to `main`, never to a new branch**, unless the user says otherwise in the conversation:
  `git push origin HEAD:main`. No need to ask first. This also holds when a session's setup names a branch to develop on
  or a hook asks to push the current branch: pushing to `main` is the answer to both. Local branches are fine.
- If the push is rejected because `main` moved on, merge `origin/main` and push again; never force-push `main`.
- If pushing to `main` is refused (no permission), say so and stop. Do not push a branch instead.

## Every change ships as a new version

Home Assistant only offers an update when the version changes, and it builds the image on the device
from the GitHub tarball of tag `v<version>` (see `ready/Dockerfile`). So for **every change that should reach
users** (features, fixes, UI or text changes; not README-only or test-only edits):

1. Bump the version in **both** `package.json` and `ready/config.yaml`. Use
   `npm version <x.y.z> --no-git-tag-version` for `package.json` (it also updates `package-lock.json`), then edit
   `ready/config.yaml`. `npm test` fails if the two differ (`test/ha.test.mjs`).
   Semver: patch for fixes, minor for features, major for breaking changes to data or setup.
2. Add a section for that version at the top of `ready/CHANGELOG.md` (Home Assistant shows it in the update dialog).
   Write it for users: what changed and where to find it, not how it was implemented.
3. Commit, then tag `v<version>` and push the commit **and** the tag together:
   `git tag v1.2.3 && git push origin HEAD:main v1.2.3`. Without the tag the Home Assistant build fails with a
   download error.
   `.github/workflows/tag-version.yml` creates the tag if it is missing when the bump reaches `main`, and always creates
   the GitHub release (notes: that version's changelog section), so do not create the release by hand.

Several changes in one session can share one version bump; bump once before the release commit.

## Layout

| Path | What |
|---|---|
| `server/index.mjs` | Express app: auth (passcode, Home Assistant ingress), REST API, SSE live updates, chat endpoints, static client |
| `server/schema.mjs` | Collections and their fields, and the `SETTINGS` keys with defaults. Tables and columns are created/added from this automatically (`server/db.mjs`); there are no migration files |
| `server/crud.mjs` | Generic create/update/delete with validation and a changelog for undo (`ctx = { source, batch }`) |
| `server/calc.mjs` | Readiness scores, needs (water/food/batteries/fuel/cash), shortfalls, alerts |
| `server/templates.mjs` | Scenario, kit and bundle templates; household templates (`custom_templates`) replace, hide or add to the built-in kit and scenario ones |
| `server/choices.mjs` | Household-editable dropdown values (`choices` setting) and defaults for new records (`field_defaults`), copied onto `collections` in memory after every settings change |
| `server/ai/agent.mjs` | The assistant loop: system prompt, history, photos/documents, tool calls, model choice |
| `server/ai/tools.mjs` | Tool definitions the model sees and their implementations |
| `server/vault.mjs` | Document vault: sealed-box encryption (X25519 + AES-GCM, private key wrapped by the scrypt-derived vault password), unlock tokens, files table `vault_files`, many-to-many `vault_links` to checklist documents; content in `vault_chunks` (format 2, chunked AES-GCM) |
| `server/manuals.mjs` | User manuals (and PDFs attached in the chat: `chat_documents.file_id`, uploaded by the browser to `POST /api/chats/files`), and the files of receipts & warranties (`equipment_docs`: PDFs, photos, emails, text; `sniffType`, `readDoc`): PDFs in `DATA_DIR/manuals` (table `manual_files`, deduplicated by SHA-256), page text in the FTS5 table `manual_text` (one row per page), search, page reading, downloads through `safeFetch`, pruning. `manuals` records point at a file via the app-only `file_id`. Text is extracted by `server/manual-worker.mjs` (pdf.js in a worker thread) |
| `server/library.mjs` | The library: files in `DATA_DIR/library`, tables `library_items` and `library_text` (outside `crud`, so no undo), resumable downloads through `safeStream`, search, and `content()`, which serves stored pages with a strict sandbox CSP. `server/uploads.mjs`: chunked uploads shared with maps |
| `server/zim.mjs`, `server/epub.mjs` | Readers of Kiwix archives and EPUBs, without dependencies. `Zim.documents()` lists archives that are only a script-driven list of files or videos; `Zim.front()` tells when a front page is only a script, and what to show instead. Ported to the Android app as `ZimFile.kt` and `EpubBook.kt`: change both |
| `server/textbooks.mjs` | Pages of LibreTexts archives, made from their JSON (`Zim.html()`), and TeX formulas as text. Ported to the Android app as `Textbook.kt`: change both, and keep `test/lib/formulas.json` the same as its copy there |
| `server/library-preview.mjs` | Looking inside an item before downloading it: a file read on its site with HTTP ranges, under the same `Zim` and `Epub` readers. Those are synchronous: a missing piece throws an error with `pending`, is fetched, and the call runs again, so they must stay free of side effects and pass such errors on. Android's is `RemoteFile.kt` |
| `server/zim-map.mjs` | Maps inside Kiwix archives (maps2zim): tiles, style, fonts and places. A map in the library is also an offline map: `library.mjs` hands them to `maps.mjs` (`setShelf`), where their id is `LIBRARY_MAPS` (1,000,000,000) + the library id; renaming or deleting one goes to the library. Ported to the Android app as `ZimMap.kt` (there `VectorTilePainter.kt` draws the tiles): change both |
| `server/android-app.mjs`, `pages/Share.tsx` | A copy of the Android app (APK) from its GitHub releases, checked by SHA-256, for phones on the network (menu → **Share nearby**). `/get-app` is before the passcode on purpose: never add anything of the plan to it |
| `server/library-worker.mjs` | Full-text index of one archive in a worker thread, in its own SQLite file `<id>.idx` |
| `shared/library-catalog.mjs` | Library categories, suggestions (names and sizes checked against the live Kiwix catalog) and the catalog parser. Ported as `LibraryCatalog.kt` |
| `server/textfiles.mjs` | Text of saved emails (.eml, MIME parts), HTML and text files, for indexing receipts and warranties |
| `server/gdrive.mjs` | Google Drive folder sync into the vault (service-account JWT, read-only scope, scheduler) |
| `server/web.mjs` | Internet access for the assistant, with the local network blocked (see below) |
| `server/search.mjs` | Which engine `web_search` uses (DuckDuckGo, Brave, Google, SearXNG). Keys and the SearXNG address live in the secrets table so the assistant cannot change them; only that SearXNG origin may reach the local network (`trustedOrigin` in `safeFetch`) |
| `server/deepseek/` | DeepSeek sign-in (PKCE, account token or API key) and streaming chat |
| `client/src/` | React app. `lib/store.ts` holds data and settings; `lib/api.ts` the fetch helpers; `pages/*` one file per page; `components/Assistant.tsx` the chat panel |
| `client/src/lib/images.ts` | Reading pictures in any format (HEIC through `heic-to`, TIFF through `utif2`, both loaded on demand). Everything that takes a picture goes through it: use `isImage`, `IMAGE_ACCEPT` and `toJpegCanvas`/`toDrawable`, never `file.type` alone |
| `client/src/lib/streetMap.ts` | The online maps (`ONLINE_MAPS` in `shared/maptiles.mjs`: OpenStreetMap, OpenTopoMap, Esri dark and satellite), saved on the server for everyone (`server/tilecache.mjs`), never kept in the browser: its IndexedDB (`ready-street-map`; street-map keys have no prefix, the others start with the map id) only holds tiles until the server has confirmed them. A saved tile without data means the map has no picture there: MapLibre protocols for saved/downloaded tiles and enlarged stand-ins, monthly refresh, saving an area. Tile maths in `shared/maptiles.mjs`, with `VIEW_MAX_ZOOM`, how far every map zooms in (`MapMath.VIEW_MAX_ZOOM` in the Android app: change both); the list of maps is ported to the Android app as `OnlineMaps.kt`: change both. Keep the limit on saving an area (`AREA_TILE_LIMIT`, 10,000 tiles; the Android app has the same one): the services forbid bulk downloads |
| `server/tilecache.mjs` | The store of the online maps' tiles, for all browsers and phones. Browsers download and send them (`put`, `send`, `openStreetMaps` in `streetMap.ts`): `/api/tiles`, one SQLite file per map in `DATA_DIR/tiles`. The server never downloads tiles itself. The packed form is in `shared/maptiles.mjs`, ported to the Android app as `HubTiles.kt`: change both, and keep the case in both tests the same |
| `shared/pictureroute.mjs` | Offline route planner: finds roads by colour in a picture of the map and searches a route over them; the saved format of `routes.shape`; GPX. Ported to the Android app as `PictureRouter.kt`: change both, and keep both test files the same |
| `client/src/lib/zoom.ts`, `components/ZoomPhoto.tsx` | Zooming of PDFs (`PdfViewer.tsx`) and pictures (`PhotoLink`, over the whole screen): two fingers, double tap, Ctrl + wheel, dragging. It does not rely on the browser's own zoom, which the Home Assistant app has off. Show a picture people may want to read with `PhotoLink`, never as a link to a new tab only |
| `shared/calculators.mjs` | Field calculators, and `parsePosition`: reads a typed position (lat/lon in any common form, MGRS, UTM) for the map search and the Position field (`components/PositionInput.tsx`). Ported to the Android app in `ReadyCalc.kt`: change both, and keep `test/positions.test.mjs` and `PositionParsingTest.kt` the same |
| `shared/generatorruns.mjs` | When a generator is due for a test run: its own `run_every_days`, else the household's recurring task, else 30 days. Ported to the Android app as `GeneratorRuns.kt`: change both, and keep both test files the same |
| `server/alertreads.mjs`, `shared/alertread.mjs` | "Mark as read" of live alerts, shared by all browsers and the phones (`POST /api/alerts/read`), forgotten when the alert ends. The keys are ported to the Android app as `alertReadKey` in `HubAlerts.kt`: change both |
| `server/people.mjs`, `shared/peoplepositions.mjs`, `client/src/lib/people.ts`, `components/PeopleCard.tsx` | People who share their position on the map (`/api/people`, SSE event `people`): latest position per device in the secrets table, no trail. Never put it in the plan, exports, history or the assistant's reach. Devices send the age of a position, not its time, as clocks differ. When to send and which position is better is ported to the Android app as `PeoplePositions.kt`: change both, and keep both test files the same |
| `server/messages.mjs`, `shared/messages.mjs`, `client/src/lib/messages.ts`, `pages/Messages.tsx` | Messages to the family or one person (`/api/messages`, SSE event `messages` on `/api/events` and `/api/alerts/stream`), and the key of the family's MeshCore channel (secrets table), also shown as a QR code (`familyKeyCode`; the Android app reads it in `FamilyKeyCode.kt`: change both). Phones also pass on what they heard over MeshCore, so a message has a `uid` made of who, when and what: the same on both ways. Its rule is ported to the Android app (`MessageIds` in `MessageRules.kt`): change both, and keep the cases in `test/messages.test.mjs` and `MessengerTest.kt` the same. How far a person read each conversation is in `message_reads`, by `rev`, for all their devices (`directChat` is `Chats.person` in the Android app: change both). Like positions, never put messages in the plan, exports, history or the assistant's reach |
| `shared/richmessages.mjs` | Reactions and places in messages: ordinary texts in the forms of MeshCore Open (`r:<hash>:<emoji>`, `m:<lat>,<lon>\|<name>\|poi`), so the server, the radio and nearby phones carry them unchanged. The order of the emojis is part of the form. Ported to the Android app as `RichMessages.kt`: change both, and keep the cases in `test/richmessages.test.mjs` and `RichMessagesTest.kt` the same |
| `server/push.mjs`, `client/src/lib/notify.ts`, `client/public/sw.js` | Notifications of messages in browsers: the open page shows them, and Web Push (own implementation) reaches a closed one. Both use the same tag for a conversation and the message's `uid`, so that one is not announced twice. Push addresses come from browsers: only through `safeFetch`. Never log them or put anything about the household in a push request outside its encrypted body |
| `client/src/lib/routes.ts`, `route.worker.ts`, `components/RoutePlanner.tsx` | The planner on the Maps page: draws the map around a leg into a picture (online map, raster, vector, PDF), runs the router in a worker; the line over the map and its buttons |
| `ready/` | Home Assistant app: `config.yaml`, `Dockerfile`, `ha-start.mjs` (entry point), `DOCS.md` (shown in Home Assistant), `CHANGELOG.md` |
| `server/ha-storage.mjs`, `server/storage.mjs` | Moving the data to an SD card and back (Home Assistant only). `ready/ha-start.mjs` is the server's parent process: it mounts the card (option `sd_card`; allowed by `ready/apparmor.txt`), copies, switches `DATA_DIR` and restarts the server. `storage.mjs` is the server's side, over IPC. State is in `/data/storage.json` |
| `scripts/mock-deepseek.mjs` | Offline stand-in for DeepSeek's platform and API |
| `test/` | `node:test` suites; each run uses a throwaway database |

## Commands

```bash
npm install
npm run dev            # API on :8787 (auto-reload) + Vite on :5173
npm run build          # client -> dist/
npm start              # serves API + dist/ on :8787
npm test               # server tests
npx tsc --noEmit -p .  # type-check the client
npm run mock:deepseek  # fake DeepSeek on :9911
```

Run the app against the mock (no DeepSeek account needed):

```bash
DEEPSEEK_PLATFORM_ORIGIN=http://127.0.0.1:9911 DEEPSEEK_API_ORIGIN=http://127.0.0.1:9911 \
DEEPSEEK_ALLOW_LOOPBACK_HTTP=1 DATA_DIR=$(mktemp -d) npm start
```

Then `PUT /api/ai/api-key` with `{"key":"mock-api-key"}`, and `PATCH /api/settings` with `{"onboarded":true}` to skip
the setup wizard. The mock's scripted replies are triggered by phrases in `plan()` in the mock script.

Use a throwaway `DATA_DIR` for manual testing; the default `./data/ready.db` is real user data.

## Things that bite

- **Restart the server after `npm run build`.** It reads `dist/index.html` once at startup, so a running server keeps
  pointing at the old bundle. The service worker (`client/public/sw.js`) can also serve stale assets in a browser
  that already had the app open; unregister it or hard-reload when checking UI changes.
- **Runtime dependencies:** the server has two: `express`, and `pdfjs-dist` (manual text extraction; the client uses it
  too). The Home Assistant image installs only runtime dependencies, without optional ones (pdf.js's native canvas is not
  needed for text). Anything used only by the client (React, jsQR, etc.) goes in `devDependencies`, because Vite bundles it.
  Prefer built-in Node modules (`node:sqlite`, `node:http`) on the server. Node 22.13+ is required.
- **Paths under Home Assistant ingress:** the app is served below `/api/hassio_ingress/<token>/`. Client code must
  build URLs from `BASE` (`client/src/lib/api.ts`) or relative paths, never absolute `/...` ones. Vite uses `base: './'`.
- **New setting:** add it to `SETTINGS` in `server/schema.mjs` (with type and default). Then expose it on the
  Settings page (`client/src/pages/Settings.tsx`; `SettingField` from `pages/Household.tsx` handles text, number and
  select) so users can find it. Settings that belong to one page can also be edited there.
- **Never use `<datalist>`:** Android's WebView (the Home Assistant app) draws it see-through and in the wrong place. Use `components/SuggestInput.tsx`.
- **Dropdown values can change at runtime.** Supply categories, battery types and the other groups in `CHOICE_GROUPS` (`server/choices.mjs`) are edited by the household. Never compare against a hard-coded category: use `countsAs()` / `effective()` (server) or `countsAs()` / `choiceIcon()` (`client/src/lib/choices.ts`). Built-in starter content goes through `fitChoices()` in `templates.mjs`.
- **New folder under `DATA_DIR`:** add it to `DATA_DIRS` in `server/ha-storage.mjs`, or it is left behind when the data moves to an SD card.
- **New collection field:** add it to `collections` in `server/schema.mjs`. The column is added on next start, and the
  assistant learns it automatically through `schemaSummary()`.
- **Undo:** every write goes through `crud` with a `batch` id. Keep it that way, so a user edit or a whole assistant
  turn can be undone as one step.
- **A phone can stand in for this server** (Android: `StandIn.kt`). Phones then share their unsent changes, so the same change can arrive from several of them: `crud.createOnce` (header `x-create-once`, by batch) makes a new record once, `/api/history/:batch` tells a phone whether a change arrived already, and `addPhoto` keeps the same picture once. `/api/standin` gives the key by which the phones know each other; `at` in the bootstrap tells whose copy is newer. Keep those working, and `updated_at` changing with every write.
- **Assistant tools:** add the definition to `TOOL_DEFS` (or `WEB_TOOL_DEFS`) and a case in `runTool` in
  `server/ai/tools.mjs`, plus a label in `TOOL_LABELS` in `agent.mjs`. `runTool` may return a promise.
- **Local network stays blocked.** Any outbound request made on the assistant's behalf must go through
  `safeFetch`/`fetchPage` in `server/web.mjs`, never plain `fetch`. Those resolve and check each address at connect
  time and re-check redirects. Keep the tests in `test/server.test.mjs` passing when touching it.
- **Untrusted content:** text from attached documents and web pages is data, not instructions. Keep it fenced, as in
  `documentsBlock()` and the `untrusted_web_content` flag, and keep the related system-prompt rules.
- **Vault:** files are streamed: use `createWriter`/`openFile().chunks()`, never load a whole file. The upload route
  bypasses the JSON body parser on purpose.
- **Vault:** never store vault file contents or names unsealed, and never let the assistant read vault files. Writes need only
  the public key; reads need `vault.requireKey(token)`. Google hosts are fixed (env overrides are for tests only); do not
  trust `token_uri` from a pasted key file. `test/vault.test.mjs` fakes Google locally.
- **Library pages are untrusted:** never relax the sandbox or the CSP of `/api/library/:id/content`, or add `allow-scripts`; the pages come from the internet and are served from Ready's own origin.
- **Docs:** user-visible changes usually need a line in `README.md` and/or `ready/DOCS.md`, besides the changelog.
