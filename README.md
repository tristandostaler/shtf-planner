# Ready — SHTF & emergency preparedness planner

A self-hosted planner for getting a household ready for anything from a weekend power cut to a long grid-down event. It works on a phone or a computer, keeps everything in a local SQLite database, and includes an AI assistant (DeepSeek) that can read and change every part of your plan.

## What it does

| Area | Highlights |
|---|---|
| **Dashboard** | Overall readiness score, per-area scores, days of water/food covered, weather, emergency and home sensor alerts at the top (mark them as read to make them step back), what needs attention (expired, expiring, overdue, kits due for inspection), top shortfalls (tap one to open the item or page that fixes it) |
| **Household** | People and pets; age comes from the date of birth, and daily calories from weight, age and species (Schofield for people, 70 × kg^0.75 for dogs and cats); water follows climate; each member has a medication list with quantity on hand (counted down daily from the day you counted it; fractional doses such as 0.5/day work), days of supply and expiry; your vehicles (fuel, tank, consumption) for the bug-out range check. Tap a member to see their details and photo: upload one that anyone can see, or keep it in the encrypted document vault so it shows only after the vault password (or link a picture already in the vault) |
| **Scenarios** | 15 templates (power outage, winter storm, hurricane, earthquake, wildfire, flood, pandemic, economic, civil unrest, nuclear, grid-down, house fire, heatwave, cyberattack or payment outage, stranded or lost), each with Prepare / When it hits / During / Recovery steps, a risk matrix, an optional **stored water** limit for long scenarios where you will switch to a sustainable source, and **Crisis mode** to pin an active plan to the dashboard with a crisis clock (time since it started, next radio check-in, days of water and food, sunset) and a **crisis log** (notes, decisions, one-tap family check-ins, radio traffic). **Stay or go** records what makes you leave, who decides and where you go. **Recovery & claims** has a checklist by phase and a log of claims and expenses with follow-up reminders |
| **Supplies** | Inventory with quantities, targets, calories, liters, battery types, locations and expiry dates. **Scan photo**: snap your shelves or gear and the assistant identifies the items (counts, expiry dates it can read), updates your inventory and suggests what's missing. Each item can have its own photo, and links to its manuals, receipts and warranties |
| **Lists & kits** | Go-bags, car kits, first aid, EDC, pet, baby and more, per person; click an item to read its full note and details; "Inspected today", duplicate, uncheck all |
| **Documents** | 34 recommended documents to print, keep in the go-bag, keep in a safe and back up digitally. Turn off the checks a document does not need (a key is never printed) so they don't count against you |
| **Document vault** | Encrypted copies of your documents, readable only with a vault password. A file can be linked to several checklist documents (one combined print-out can cover many), and each one counts as backed up digitally. Optional **Google Drive sync** copies one or more shared folders into the vault on a schedule for an offline backup |
| **Power & batteries** | Power stations and home batteries (EcoFlow, Jackery, Bluetti, Anker SOLIX presets) with the appliances you would run (pick each from a list, run from battery or generator): days of stored power for essentials and for everything, solar recharge per day, overload warnings and recharge reminders. Batteries needed per type from your devices and target days; generator fuel (appliances plus stations set to recharge from the generator), with a solar / stored / generator energy split a "what if I add more panels" simulation, generators (inverter or not, dual-fuel ratings, presets) with a running and charging plan and monthly test-run reminders (**Log run**), and links to the matching Supplies items |
| **Cash** | Stashes and a cash goal |
| **Comms & radio** | PACE plan, contacts (ICE, radio; export as vCard, CSV, text, Markdown or JSON), meeting points linked to map waypoints (or placed on the map from their address), a radio channel plan with standard FRS/GMRS, MURS, NOAA, CB and ham channels and **CHIRP** CSV import/export, a pick of the family's primary and backup channels (printed on the wallet cards), a check-in schedule, and a cheat sheet (phonetic alphabet, Morse player, prowords) |
| **Manuals & warranties** | Receipts, warranty cards and extended-warranty emails (photo, PDF, `.eml` or text), grouped with the manuals of the same equipment in folding sections and linked from the item on Supplies; the assistant reads them to fill in purchase and warranty details, and the dashboard reminds you a month before cover ends. PDF user manuals for your equipment, kept on the server and readable offline in a built-in page-by-page viewer (swipe or arrow keys to turn pages, two fingers or a double tap to zoom), with contents (the PDF's bookmarks or one the assistant writes) and full-text search inside one or all manuals, receipts and warranties. The assistant answers questions from them with links to the page, writes summaries, finds manuals online for your equipment, follows the QR code on a device's label, and keeps a PDF attached in the chat as a manual or receipt |
| **Library** | Books, guides and offline encyclopedias kept on the server: PDF, EPUB and Kiwix (ZIM) files read directly in the app, without a Kiwix server. Pick from suggestions or the whole Kiwix catalog, look inside before downloading, download from a web address (resumable) or upload; browse by category and search the text of everything at once. A map in the library opens on Offline maps. The assistant can search it and links to the page |
| **Offline maps** | MBTiles and PMTiles served by Ready itself, the Kiwix maps downloaded in the Library (whole countries, with street and place names), map PDFs with GeoPDF georeferencing and your GPS position, waypoints, meeting points and home on the map, and a search that goes to typed coordinates or an address. Online maps (OpenStreetMap streets, OpenTopoMap topographic, Esri dark and Esri satellite) are saved on the server as you browse, or by area, for every browser and phone to use without internet. People who turn on **Share my position**, in a browser or the Android app, see each other live on the map. An offline route planner follows the roads drawn on any of these maps, by car or on foot, with corrections by hand and GPX export |
| **Messages** | Texts, emojis, reactions, places on the map, pictures and files to the whole family or to one person, between browsers and the Android app. With MeshCore radios on the phones (Android app 1.60 or later), messages, positions and small pictures also travel without internet, and the family's radio messages show up here |
| **Field tools** | Offline calculators: water treatment, units, power/wire/solar sizing, rationing, rainwater, heat index and wind chill, sun and moon, UTM/MGRS coordinates and bearings, vehicle range, and an **antenna builder** (dipole, ground plane, J-pole, end-fed) with build directions. Reference cards for first aid, warning signs, interrupted care, distress, radiation and chemical releases, water, CO, utilities, signaling, knots and navigation, plus your own cards |
| **Home Assistant sensors** | Live power-station charge, freezer/fridge/tank alerts, water leak, smoke and other on/off alarms, a barometer that warns when pressure falls fast, and a grid-power sensor that can turn on crisis mode during an outage |
| **Alerts** | One page for what is happening now, with a badge in the menu: home sensor alerts and readings, and optional weather and emergency alerts for the home location from the US National Weather Service or Environment Canada |
| **Tasks & skills** | Recurring maintenance (rotate water, test the generator…) that reschedules itself; skill levels against targets |
| **Shopping** | Generated from shortfalls in one tap, or one shortfall at a time |
| **Print binder** | A printable paper copy of the whole plan: radio plan, map places with MGRS grid references, wallet cards for each person (pick who is listed under "If found or hurt, call", up to five, for everyone and for each person on **Household**), a crisis log sheet and the reference cards. Content comes from the rest of the plan (each section links to where it's edited); phone numbers and shut-off locations are filled in on the page. Pick the sections to print, or use **None** and then one section to print just that part. In the Home Assistant Android app, which has no print dialog, the print buttons save a PDF to Downloads instead. **Offline copy for phones** saves it as one HTML file that opens with no server, with the Field tools calculators built in, or as Markdown or plain text (pick the type next to the button) |
| **Activity & undo** | Every change, by you or by the assistant, can be undone; a whole assistant turn undoes as one step |
| **Customize** | Your own supply categories (and what each counts toward: water, food, fuel, batteries), battery types, document and scenario categories and other dropdowns; defaults that pre-fill new records; editable kit and scenario templates, plus **Save as template**. **Suggest** in every form lets the assistant fill in the empty fields |

Changes show up live on every open device. It installs as an app (PWA) and the last-loaded data stays readable offline.

Ideas were borrowed from open-source prep projects on GitHub (HomePrep, Prepper for Android, TASK, BugOutBag and others): area readiness scores, expiry tracking, recurring maintenance, shortfalls → shopping list, and per-scenario plans.

## Document vault

Files in the vault are encrypted in the database: each file and its name are sealed to the vault's X25519 public key
(ephemeral ECDH + HKDF-SHA256 + AES-256-GCM). The private key is encrypted with a key derived from the vault password
(scrypt) and is only held in server memory for 10 idle minutes after an unlock. So adding files (uploads, Drive sync)
never needs the password, but opening, downloading, linking or deleting does. Wrong passwords are slowed down and
locked out after five tries. The password cannot be recovered; **Erase vault** is the way out if it is lost. Readable
without the password: the number of files, their sizes and dates, which checklist document each one backs up, and
Google Drive file ids.

**Google Drive sync** uses a Google Cloud service account (read-only Drive scope), so it needs no browser sign-in and
works under Home Assistant:

1. In Google Cloud Console create a project, enable the **Google Drive API**, create a service account and download a
   JSON key for it.
2. Share each Drive folder with the service account's email address (Viewer).
3. In Ready, open **Document vault → Google Drive sync**, choose the key file, paste the first folder link and pick how
   often to sync (default every 24 h). Add more with **Add a folder**; removing one stops syncing it and keeps
   its files.

Subfolders are included, and each file's path starts with its folder's name. A folder that can't be read is reported on
its own and the others still sync. Google Docs, Slides and Drawings are saved as PDF and Sheets as `.xlsx`; files over the vault's
size limit are skipped. Files deleted from Drive are kept in the vault and marked "No longer in Drive". Files up to 4 GB are accepted (`VAULT_MAX_FILE_MB` changes the limit); content is encrypted in 4 MB chunks, each
authenticated with its position and an end-of-file flag, so large files stream through without being held in memory and
reordered or truncated chunks are detected. Downloads use one-time links valid for a minute. Set `GDRIVE_SYNC=0` to turn
the scheduler off.

## Run it

Needs **Node.js 22.13 or newer** (it uses the built-in `node:sqlite`).

```bash
npm install
npm run build
npm start            # http://127.0.0.1:8787
```

The first visit opens a short setup wizard. Data is stored in `./data/ready.db`.

### Development

```bash
npm run dev          # API on :8787 with auto-reload + Vite on :5173
npm test             # server tests (throwaway database)
```

### Configuration

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `8787` | HTTP port |
| `HOST` | `127.0.0.1` | Interface to listen on. Use `0.0.0.0` to reach it from your phone on the same network |
| `APP_PASSCODE` | — | Require a passcode before anything is shown. **Set this whenever `HOST` is not loopback** |
| `DATA_DIR` | `./data` | Where the database lives |
| `DEEPSEEK_PLATFORM_ORIGIN` / `DEEPSEEK_API_ORIGIN` | DeepSeek's | Override for testing (see the mock below) |
| `MAPS_MAX_FILE_MB` | `16384` | Largest offline map file accepted (stored in `DATA_DIR/maps`) |
| `MANUAL_MAX_MB` | `200` | Largest manual PDF or receipt / warranty file accepted (stored in `DATA_DIR/manuals`; downloads by the assistant stop at 80 MB) |
| `LIBRARY_MAX_FILE_MB` | `204800` | Largest library file accepted (stored in `DATA_DIR/library`) |
| `LIBRARY_AUTO_INDEX_PAGES` | `500000` | Kiwix archives with more pages than this are searched by title only, until you ask for their text to be indexed |
| `LIBRARY_CATALOG_URL` | `https://opds.library.kiwix.org` | Kiwix catalog to browse |
| `HA_POLL_SECONDS` | `60` | How often linked Home Assistant sensors are read (alarms and grid power: every 10 seconds) |
| `HA_SYNC` | on | Set to `0` to stop reading Home Assistant sensors |
| `ALERTS_POLL_MINUTES` | `10` | How often official alerts are checked (when turned on in Settings) |
| `ALERTS_SYNC` | on | Set to `0` to never check official alerts |
| `APP_SYNC` | on | Set to `0` to not fetch and update the copy of the Android app by itself |

### Manuals

Manual PDFs are kept in `DATA_DIR/manuals`, not encrypted (unlike the vault), so the assistant can read them; they are not part of the JSON export. When a PDF arrives, a worker thread reads the text of each page and the PDF's bookmarks with pdf.js, and the text goes into an SQLite FTS5 index, one row per page (stemmed words, BM25 ranking). The assistant searches that index (`search_manuals`) and reads pages by number (`read_manual`), so it never re-reads a whole manual to answer a question and every hit has a page to open. There are no embeddings: DeepSeek offers no embedding API and a local model would be a heavy dependency; the assistant compensates by searching with the manual's own words and synonyms. Scans without a text layer can be viewed but not searched. The assistant downloads manuals (`save_manual_from_url`) through the same guarded fetch as its other web tools, so it cannot reach your local network. QR codes are decoded in the browser (BarcodeDetector where available, else jsQR).

Receipts and warranties (`equipment_docs`) keep their files in the same store and the same table (`manual_files`, with a `mime` column): PDFs, photos (JPEG, PNG, WebP, GIF, HEIC), saved emails and text or HTML files, recognised from their bytes. The text of PDFs, emails (`server/textfiles.mjs` decodes MIME parts, quoted-printable and encoded headers) and text files is indexed like a manual's and read with `read_equipment_document`; photos are shown in the browser and sent to the assistant as photos. Emails and HTML are only ever downloaded, never rendered by the app. A record is grouped with the equipment it names (`item_collection` + `item_id`, like a manual) or, failing that, with the manual it names (`manual_id`).

### Library

Files are kept in `DATA_DIR/library`, not in the database and not in the JSON export. `server/zim.mjs` reads Kiwix archives in place (uncompressed or Zstandard, which needs Node.js 22.15 or newer; archives from before about 2021 use LZMA, which Ready does not read) and `server/epub.mjs` reads EPUBs. Their pages are shown in a sandboxed frame with scripts and outside requests blocked, so archives built as interactive apps show a plain list of their documents and videos, or the plain version they come with (Project Gutenberg), instead. Those with neither (PhET, freeCodeCamp) cannot be shown; the preview says so. LibreTexts pages are made from the archive's data (`server/textbooks.mjs`), with formulas as text. Kiwix **maps** (`maps_…`) are shown on Offline maps instead. Text is indexed in a worker thread: PDFs and EPUBs by page or chapter in the database, each archive in its own SQLite file beside it (roughly a fifth to the whole of the archive's size).

**Preview** opens an item where it is on its web site, before it is downloaded (`server/library-preview.mjs`): archives and EPUBs are read piece by piece with HTTP range requests, kept in memory for a short while and never saved. It needs internet, and a site without range requests can only be previewed for files up to 50 MB.

### Offline maps

Maps in the **Library** are listed here too and open here: Kiwix maps (OpenStreetMap by country or region, with their own style, names and place search), MBTiles, PMTiles and GeoPDFs. `server/zim-map.mjs` reads the tiles out of the archive; nothing is copied. Rename or delete such a map in the Library.

Other maps are added on **Offline maps**: MBTiles or PMTiles (raster or vector tiles; those vector maps are drawn with a simple built-in style and no labels, since they come without fonts), or a PDF map. Georeferenced PDFs (ISO 32000 GeoPDF, as published by USGS and USFS) show your position. Map files are kept in `DATA_DIR/maps`, not in the database, and are not part of the JSON export. Uploads are sent in 8 MB pieces (smaller if a proxy refuses them), so a reverse proxy's request size limit doesn't get in the way. Four **online maps** can be picked on the map itself or in the list: **Street map** (OpenStreetMap), **Topographic map** (OpenTopoMap), **Dark map** and **Satellite** (both Esri). Each is saved on the server as you browse it (`DATA_DIR/tiles`), refreshed monthly, and shown in every browser without internet; where only a zoomed-out tile is saved, or the satellite has no closer picture, that tile is enlarged. Any map can be zoomed in far past its own detail: its picture is enlarged. The page opens on your position when this device may be located (**Show my position** is remembered), else around home when that is set. The download button on the map saves the area on screen for the zoom levels you pick, up to 10,000 new tiles at a time (the map services do not allow bulk downloads); it stops when the service keeps refusing tiles. Browsers do the downloading and send the tiles to the server; they keep one only until the server has it. What browsers kept for themselves before 1.78 is moved there when they next open **Offline maps**. The Android app (1.74 or later) takes tiles from the server before asking the internet, or copies a whole map at once. **Clear saved areas of this map** under the map list deletes them. The star next to a map makes it the one the page opens on; **Settings → Default map** does the same. The map can be shown fullscreen and resized. Click or right-click the map to add a waypoint, meeting point or home there. The magnifier on the map goes to a position typed as decimal degrees (`45.5017, -73.5673`), letters (`42.36N 71.06W`), degrees and minutes with or without seconds (`45°30'06"N 73°34'02"W`), MGRS or UTM: it puts a pin there, from which you can add a waypoint, meeting point, home or route. That works without internet; anything else typed there is looked up as an address on Nominatim. The position field of a waypoint or meeting point reads the same forms. A meeting point can be linked to a waypoint so they share one spot; giving it an address looks the address up on OpenStreetMap's Nominatim (only when you save or press **Find address**, and only the address is sent); tap a place on the map to edit, delete or move it (choose **Move**, then drag it). Your position needs a secure connection (https, or `localhost`), as browsers only give location to secure pages. Inside Home Assistant, when the browser gives none (as in its Android app), the map shows where Home Assistant last saw your own phone, and how long ago.

**People on the map:** turn on **Share my position** under **People** (off by default, per device) and everyone who can open this server sees where you are, as exactly as the device knows it, with a circle for the accuracy. A browser shares only while Ready is open; the Android app (1.54 or later) also shares in the background. The server keeps only the latest position of each device, until sharing is turned off or for 24 hours without news. Positions are not in the plan, its history or its JSON export, and the assistant does not see them. They are in the database file, so in backups of the data folder.

**Messages:** each device chooses a name on **Messages**. **Send a place** (the pin) puts a waypoint, a meeting point, your position, coordinates or a spot chosen on the map in a message, and **Send in Messages** on the map does the same from there. Places and reactions are written the way MeshCore Open writes them, so that app understands them too. There are no accounts, so anyone who can open this server can use any name and read its direct messages. Messages and their files (up to 10 MB each) are in the database file, not encrypted, so in backups of the data folder; they are not in the plan, its history or its JSON export, and the assistant does not see them. The server keeps the latest 5,000 messages and 300 MB of files. It also makes the family's key (for the MeshCore channel and nearby phones) and gives it to the phones; **Messages → Family key** shows it as a QR code for a phone that cannot reach the server. The server itself needs no radio: phones that have one pass on what the family says over the radio. What you write in a browser is not sent over the radio. The server keeps how far each person has read each conversation, so what is read on one device is read on all of theirs (Android app 1.72 or later).

**Notifications of messages in a browser** are turned on under **Messages**, per browser, and need https (or `localhost`). An open page shows them itself, without internet. When the browser supports Web Push, the server also reaches it while Ready is closed, through the push service of the browser's maker (Google, Mozilla, Apple, Microsoft): both need internet, the text is encrypted for that browser (RFC 8291), and the service sees only that something was sent, when and how large. Nothing is sent to a push service unless somebody turned notifications on. Not when closed under Home Assistant ingress, which has no service worker.

**Routes** are planned on the map itself, in the browser and without internet: the part of the map between two stops is drawn into a picture, each pixel is recognised as a road (by kind), path or something else from its colour, and the cheapest way through is searched for (A*, `shared/pictureroute.mjs`, in a web worker). This works on the street map, raster MBTiles/PMTiles and GeoPDFs alike; vector maps are drawn with only their roads for it. OpenStreetMap's colours are known; for a map with other colours, **Road colour** learns them from a tap on a road. Lettering over a road is bridged, and stretches that are not on a recognised road are drawn in red. Drag the line, move or remove its points, or draw a part by hand to correct it. One leg can be about 20 km as the crow flies on the street map: add stops for longer routes. The picture says nothing about one-way streets, closures, or roads that cross without meeting, so check a route before relying on it. Saved routes are part of the plan (collection `routes`), and can be exported as GPX.

### Use it from your phone

```bash
HOST=0.0.0.0 APP_PASSCODE='choose-something-long' npm start
```

Open `http://<computer-ip>:8787` on the phone and use "Add to Home Screen". Opened this way the DeepSeek sign-in uses the paste step described under Home Assistant below, or you can sign in once from the computer itself. This is plain HTTP on your home network, so only do it on a network you trust. Keep it on your own machine or home network; don't expose it to the internet.

### Hand out the Android app

[Ready for Android](https://github.com/tristandostaler/Ready-Android/releases/latest) works offline and keeps its own copy of the plan. Ready gets a copy of it (about 50 MB) from GitHub when it starts, checks it against GitHub's checksum, and looks for a newer version every 6 hours; without internet, it keeps the copy it has. Phones on your network then install it from this server, also without internet: scan the code shown in **Share nearby** (menu → Tools), or open `/get-app` in the phone's browser. That page needs no passcode, because a new phone has none: it has only the app, and nothing of your plan. Set `APP_SYNC=0` to turn this off; the button in **Share nearby** still gets the copy.

### When the server is out of reach

With the Android app 1.69 or later, one of the phones can stand in for the server (in the app: **More → Stand-in Hub**). The others find it on the home network or as a nearby phone, and their plans stay the same: supplies, lists, tasks, places, settings and photos. When the server is back, whichever phone reaches it first brings all the changes, and each arrives once. Every phone must have synced with version 1.68 or later once before that, to get the key by which they know each other. Browsers cannot use a stand-in.

## Run it in Home Assistant

Ready can run as a Home Assistant **app** (formerly called an add-on). It then opens from the Home Assistant sidebar, also in the Home Assistant mobile app, and Home Assistant handles sign-in.

[![Open your Home Assistant instance and show the add app repository dialog with this repository pre-filled.](https://my.home-assistant.io/badges/supervisor_add_addon_repository.svg)](https://my.home-assistant.io/redirect/supervisor_add_addon_repository/?repository_url=https%3A%2F%2Fgithub.com%2Ftristandostaler%2Fshtf-planner)

**Install from this repository (easiest).** Click the button above, or in Home Assistant go to **Settings → Apps → App store → ⋮ → Repositories** and add `https://github.com/tristandostaler/shtf-planner`. Then install **Ready – Preparedness Planner**, start it, and turn on **Show in sidebar**. Home Assistant builds the image on the device the first time, which takes a few minutes.

**Install as a local app.** Copy the `ready/` folder from this repository into the `local_apps` share (Samba share or SSH app), so you have `local_apps/ready/config.yaml`, then use **Check for updates** in the App store menu. The image still downloads its source from GitHub, so the version in `config.yaml` must have a matching tag there.

**Maintainers: publishing a release.** The image is built on the device from the GitHub source tarball of tag `v<version>`, where the version comes from `ready/config.yaml`. No build output is committed. To release:

1. Bump `version` in both `package.json` and `ready/config.yaml` (`npm test` checks they match).
2. Add a section for the version at the top of `ready/CHANGELOG.md`.
3. Commit, then tag and push the tag: `git tag v1.2.3 && git push origin main v1.2.3`.

When the bump reaches `main`, the **Tag and release version** workflow creates the tag if it is missing, and the GitHub release with that changelog section as its notes.

Home Assistant offers the update after its next store refresh. Push the tag before (or with) the commit that bumps the version, or the build will fail with a download error.

**Where the data lives.** The database is stored in the app's config folder, `/app_configs/<repository>_ready_planner/ready.db` (`local_ready_planner` for a local app), which is mounted at `/config` in the container. Updates, restarts and rebuilds don't touch it, and Home Assistant backups include it. The app is briefly stopped during a backup so the SQLite copy is consistent.

**SD card or USB drive (optional).** Choose the card's partition in the app's Configuration tab (`sd_card`), restart, and use **Settings → Storage** in Ready to move all the data there, or back. A daily copy of the database stays in the config folder for backups; maps, manuals and library files on the card are not backed up. Steps and limits are in `ready/DOCS.md`.

**DeepSeek sign-in under Home Assistant.** Approve in the DeepSeek tab. That tab then tries to open `http://127.0.0.1:8787/oauth/callback?...` and shows an error, which is expected. Copy that address and paste it into Ready's **Finish sign-in** box. API keys work as usual.

**Direct access (optional).** By default Ready is reachable only through Home Assistant. To also open it at `http://<home-assistant>:8787`, set a `passcode` in the app's Configuration tab and enter `8787` as the port in its Network section. Without a passcode the direct port stays off.

The user-facing documentation shown in Home Assistant is in `ready/DOCS.md`.

## The AI assistant (DeepSeek)

Open it with the ✨ button or **Ctrl/⌘ + J**. It sees the page you're on and can list, search, create, update and delete anything, apply templates, calculate needs, build the shopping list and take you to pages. Each change it makes shows as a chip, and **Undo these changes** reverts the whole turn.

Connect in **Settings & AI**:

1. **Sign in with DeepSeek** — the same browser sign-in the DeepSeek Harness uses, billed to your DeepSeek platform credits. The app shows your balance and a top-up link. On the computer running Ready this is fully automatic. From any other device (a phone, Home Assistant), DeepSeek sends the approval to a `127.0.0.1` address that page can't open, and you paste that address back into Ready to finish. Once signed in, every device shares the account.
2. **API key** — paste a key from platform.deepseek.com. This is the fallback if account sign-in isn't available to you.

You can choose the model, whether "thinking" is used and, with thinking on, the reasoning effort (low, high or max). The model list is read from DeepSeek (`GET /models`) for your sign-in or API key, with a refresh button next to it; the last list is kept if DeepSeek cannot be reached. Credentials stay in the local database and are only sent to DeepSeek.

**Custom instructions.** Under **Settings → Assistant → Custom instructions**, write what the assistant should know or do in every chat (your situation, the language to answer in, how long answers should be). They are added after the built-in rules, which keep priority, and are shared with the Ready Android app (version 23 or later). The assistant cannot change them itself.

**Edit and retry.** The pencil under a message you sent puts it back in the text box, with its photos and documents, to change and send again; the arrow asks for a new answer to the same message. Either way the new answer replaces the old one and everything after it. Changes the assistant already made to your plan stay: use **Undo these changes** first if you don't want them made twice.

**Photos.** Use the camera button (or drag and drop, or paste) to attach up to 4 pictures per message: JPEG, PNG, WebP, GIF, HEIC/HEIF, AVIF, TIFF, BMP or SVG. They are converted to JPEG in your browser, at most 1600 pixels on the long side and without their location data, before they are sent.

**Documents.** Use the paperclip (or drag and drop, or paste) to give the assistant PDFs, Word (`.docx`) and text-like files (`.txt`, `.md`, `.csv`, `.json`, `.html`, `.ics`, `.vcf`…): an insurance policy, an appliance manual, a contact sheet, a medication list. Text is extracted in your browser (so scanned PDFs without text won't work; send photos of the pages instead) and only that text is sent, up to 5 files per message and 150,000 characters each. The assistant reads it, summarises it and adds what is useful to your plan. In later messages it is told the document exists and re-reads it on demand rather than carrying it in every request. Documents are kept in the local database with the chat and deleted with it.

**Internet access.** The assistant can search the web and read public pages, for things like shelf life, product specs, local rules and current official guidance. Turn it off under **Settings → Assistant → Internet access**.

Pick the search engine under **Settings → Assistant → Web search**:

| Engine | Setup | Notes |
|---|---|---|
| DuckDuckGo | none (default) | Reads DuckDuckGo's results page. DuckDuckGo often blocks automated requests, sometimes for days. |
| Brave Search | API key from [brave.com/search/api](https://brave.com/search/api/) | Searches go one at a time, about a second apart, to stay within the plan's rate limit. |
| Google | API key plus a [Programmable Search Engine](https://programmablesearchengine.google.com/) ID set to search the entire web | Custom Search JSON API. Google has closed it to new customers and plans to retire it, so this is only for existing keys. |
| SearXNG | address of your own server | Enable JSON output (`search: formats: [html, json]` in `settings.yml`) and turn the `limiter` off or allow Ready's address. This one address may be on your local network; nothing else may. |

Keys and the SearXNG address are kept in the server's secrets table (like the DeepSeek API key), not in settings, so the assistant can neither read the keys nor change where searches go.

Apart from a SearXNG address you set, the assistant cannot reach your local network: the server resolves every host name itself and refuses any address that is not public (loopback, `10/8`, `172.16/12`, `192.168/16`, link-local including `169.254.169.254`, CGNAT, unique-local and link-local IPv6, IPv4-mapped forms, and so on). The check runs on the address actually being connected to, redirects are re-checked at every hop, and IP-literal, `.local`/`.lan`/`.internal` and single-label names, credentials in URLs and unusual ports are refused too (see `server/web.mjs`). Page and document text is passed to the model as untrusted data, and the assistant is told never to put your details into a search or address. This is enforced inside Ready; it is not a firewall, so if you need a hard guarantee for the whole container, also block its access to your LAN at your router.

> The account sign-in follows the DeepSeek Harness's own (unpublished, early-release) protocol, reconstructed from its npm packages. It could change or be limited to official clients at any time. If it fails, use an API key.

### Mock DeepSeek (offline testing)

```bash
npm run mock:deepseek    # fake platform + API on :9911
DEEPSEEK_PLATFORM_ORIGIN=http://127.0.0.1:9911 DEEPSEEK_API_ORIGIN=http://127.0.0.1:9911 \
DEEPSEEK_ALLOW_LOOPBACK_HTTP=1 npm start
```

The mock supports sign-in, balance, models and a scripted assistant (try "add rice", "delete rice", "pack my bag", "show documents", "web fetch", "web fetch local"). Set `MOCK_MODELS=a,b,c` to change the models it lists.

## Back up your data

- **Settings → Export** downloads everything as JSON; **Import** restores it. CSV export is available per collection.
- Or copy `data/ready.db` while the server is stopped.
- Print the binder and keep a paper copy: it's the backup that works when nothing else does.

## License

The code is under the [MIT License](LICENSE). The packages it uses keep their own licenses; among those built into the
web client, `heic-to` (opens HEIC photos) is LGPL-3.0. Map data is ©
[OpenStreetMap contributors](https://www.openstreetmap.org/copyright). The topographic map is by
[OpenTopoMap](https://opentopomap.org/about) (CC-BY-SA), with SRTM elevation data; the dark and satellite maps are
powered by [Esri](https://www.esri.com) and its data providers, under Esri's terms.
