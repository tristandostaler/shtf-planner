# Ready – Preparedness Planner

Ready helps your household prepare for power outages, storms, evacuations and longer emergencies. It tracks what you have, works out what you need for your household, and tells you what to do next.

## Getting started

1. Start the app and turn on **Show in sidebar**.
2. Open **Ready** from the sidebar. A short setup wizard asks about your household, how many days you want to be self-sufficient, and which scenarios and kits to start with.
3. Optional: connect the AI assistant in **Settings & AI** (see below).

It works in the Home Assistant mobile app too: open Ready from the sidebar.

## Where your data is stored

Everything — your plan, checklists, settings, assistant chats and DeepSeek sign-in — is stored in one SQLite file:

```
/app_configs/<repository>_ready_planner/ready.db
```

For an app installed from the local apps folder this is `/app_configs/local_ready_planner/ready.db`. You can see it with the Samba or SSH apps.

- **Updates, restarts and rebuilds keep it.** The folder is outside the app's container.
- **Home Assistant backups include it.** The app stops for a moment while a backup is taken so the database is copied consistently, then starts again.
- You can also export a JSON backup from **Settings & AI → Export backup**, and import it again on any Ready install.

Treat backups as sensitive: they contain your household details and your DeepSeek sign-in.

The **document vault** is stored in the same database, so Home Assistant backups include it. Its files stay encrypted
there and can only be opened with your vault password. The JSON export does not include the vault.
Member photos that are visible without a password are included in the JSON export; photos kept in the vault are not.

### Use an SD card or USB drive

Maps and library archives can fill the internal storage. Ready can keep all its data on a card or drive instead:

1. Format the card on a computer as **ext4** (best: it copes with power cuts) or **exFAT**. FAT32 works, but not for files over 4 GB. Ready never erases a card, and other files on it are left alone.
2. Put it in the machine that runs Home Assistant.
3. In Home Assistant, open the app's **Configuration** tab, turn on **Show unused optional configuration options**, and choose the card under **SD card or USB drive**. Pick its partition: the name usually ends in `part1`. The disk Home Assistant runs on cannot be used. Save and restart the app.
4. In Ready, open **Settings → Storage** and tap **Move everything to the card**.

You can keep using Ready during the copy (let library downloads finish first). It closes for a few minutes at the end. The internal files are deleted once Ready runs from the card. If the app restarts during the copy, it goes on by itself. **Move back to internal storage** does the reverse; do that before you change or clear the option.

Good to know:

- The data is on the card in the folder `ready-planner`. Don't take the card out while the app is running.
- **Backups:** Home Assistant backups cannot include the card. Ready keeps a copy of the database (your plan, chats and vault) in the app's config folder under `card-copy/`, renewed once a day, and that copy is in the backups. Maps, manuals and library files are not. If the vault is so large that the copy does not fit, **Storage** says so.
- **Restoring a backup does not change the card.** To go back to the plan in the backup, clear the option, restart the app, and choose **Continue with that copy**.
- **If the card is missing or broken**, Ready shows a page that says so and starts by itself when the card is back. You can also choose **Continue with that copy** there. If Home Assistant refuses to start the app because the device does not exist, clear the option first.
- **Changing to another card:** stop the app, copy the whole `ready-planner` folder to the new card (with its `storage-id` file), choose the new card in the **Configuration** tab, and start the app when the copy is complete. If library items say their file is gone, check that the files are in `ready-planner/library` and restart the app: nothing needs to be downloaded again.
- **After reinstalling Home Assistant**, choose the card again and tap **Use the data on the card** in **Settings → Storage**.

## Customize

The **Customize** page (menu → Tools) lets you change the app's dropdown values (supply categories and what each counts toward, battery types, document and scenario categories, contact roles, meeting point kinds), the values new records start with, and the kit and scenario templates offered when you create a list or scenario. **Save as template** on a list or scenario makes a template from it. Every change can be undone on **Activity & undo**. The **Suggest** button in add and edit forms asks the assistant to fill in the empty fields; it needs the assistant to be set up.

## Power stations

On **Power & batteries**, add your power stations or home batteries (EcoFlow, Jackery, Bluetti, Anker SOLIX and others; pick a model or enter its capacity) and the appliances you would run during an outage, choosing each one from a list and whether it runs from a battery or from the generator (generator appliances size your fuel, and a station can be set to recharge from the generator for whatever solar cannot cover). The **Stored power** card splits your target days' energy into solar, stored charge, generator recharging and anything not covered, and lets you try extra panel watts to see how much fuel they would save. Add your generator (pick a model such as the Firman WH3300iE, or let the assistant fill in its specs) to check what it can run at once on the fuel you'll use and get a charging order for your stations. On **Maps**, the star next to a map makes it the one the page opens on (also in **Settings → Default map**). Tap **Log run** on a generator after a test run (about monthly, under load); Ready reminds you when the next one is due. Power stations and generators can be linked to the matching item in Supplies. Ready works out how many days the stored power lasts, how much solar panels add back each day, and reminds you to keep the stations charged. The specs it fills in are approximate, so check them against your unit's label.

## Manuals

Open **Manuals & warranties** (menu → Stock) to keep the PDF user manuals of your equipment. **Upload PDF** adds files from your phone or computer; **Scan QR code** reads the code on a device's label and asks the assistant to find its manual; **Find manuals** asks the assistant to look up manuals for the equipment in your plan (this needs internet access to be on under **Settings → Assistant**). Open a manual to read it page by page (swipe left or right on a phone, or use the arrow keys on a computer; zoom with two fingers, a double tap, or Ctrl and the mouse wheel), jump to a section from **Contents**, or search inside it; the search box on the Manuals page searches all of them, and your receipts and warranties too (a photo is found by the details filled in on its page). The assistant can answer questions from your manuals and links to the page it used. Manual files are stored in the app's config folder under `manuals/`, so Home Assistant backups include them. They are not encrypted (keep private papers in the vault) and are not in the JSON export. A scanned PDF without text can be viewed but not searched. A PDF attached in the assistant chat is kept too: ask the assistant to save it as a manual or receipt, or tap the book icon on the attachment. Attached PDFs are stored with the manuals and removed when their chat is deleted (unless they were saved).

The same page keeps **receipts and warranties**: **Add receipt or warranty** takes a photo, a PDF, a saved email (`.eml`) or a text file, and each piece of equipment gets its own line, which unfolds to its manuals, receipts and warranties. On **Supplies**, items with a manual or a receipt / warranty have links that open them (also in the item's details, where you can add a receipt), and each equipment line links back to its item. Open one and tap **Read and fill in** to have the assistant note the purchase date, store, price, serial number and how long the warranty lasts; the dashboard then reminds you a month before it ends. These files are stored with the manuals, not encrypted.

## Library

**Library** (menu → Stock) keeps books, guides and offline encyclopedias on your server: PDF, EPUB and Kiwix (ZIM) files, pictures, audio, video and text. Tap **Add** to pick from the suggestions, browse the Kiwix catalog, give a web address or upload a file. Downloads need internet; everything already in the library works without it. The search box looks through all of it; open an item to search or browse inside it.

**Maps** you download here (search the Kiwix catalog for “maps” and your country) open on **Offline maps** and are in its list, with your places, your position and the route planner. A place found by the search box opens on the map too. The **i** button on a map's card shows its details, to rename or delete it.

Not sure about an item? Tap **Preview** beside it to look inside before you download it. It opens in the same reader, straight from its web site, and nothing is saved until you tap **Download**. A preview needs internet, and the first page of a large archive can take several seconds.

A few Kiwix archives are apps made of scripts, which Ready does not run (simulations, some courses): use **Preview** before downloading to see whether one can be shown.

Kiwix archives range from a few megabytes to over 100 GB, so check the size and the free space shown before you download. They are stored in the app's config folder under `library/`, and **Home Assistant backups leave them out**: after a restore, tap **Resume** beside each to download it again, or upload it again if it came from your device. PDFs and EPUBs are included in backups. Very old archives (before about 2021) use a compression Ready cannot read; download a newer edition.

## Stay or go, recovery and claims

On **Scenarios**, **Stay or go** holds what makes you leave, who decides, the phrase that means "leave now", your destination and backup (from your meeting points) and the room you stay in otherwise. **Recovery & claims** has the recovery checklist and a log of claims and expenses; give one a follow-up date and the dashboard reminds you from 3 days before until you mark it resolved.

## Offline maps

Maps downloaded in the **Library** are listed here by themselves. They stay in the Library's folder, which Home Assistant backups leave out.

Add MBTiles or PMTiles files, or a map PDF, on **Offline maps** (menu → Plan). Map files are stored in the app's config folder under `maps/`, so Home Assistant backups include them; large map files make backups larger. They are not in the JSON export. Large files are uploaded in pieces, so the ingress proxy's request size limit doesn't apply. Use the button in the map's corner to view it fullscreen, and the handles under it, on its right edge and in its corner to change its size; when you make it wide, the panel beside it moves below. Click or right-click the map to add a waypoint or meeting point there. **To go to coordinates**, tap the magnifier on the map and type or paste them as decimal degrees (`45.5017, -73.5673`), letters (`42.36N 71.06W`), degrees and minutes with or without seconds (`45°30'06"N 73°34'02"W`), MGRS or UTM; a pin shows the spot, and you can add a waypoint or meeting point there. This works without internet. You can also type an address there (needs internet). Tap a place to edit, delete or move it (choose **Move**, then drag it). On **Comms & radio**, a meeting point can be linked to a waypoint (they then move together), and a meeting point's address can be looked up to add a waypoint there; that lookup uses OpenStreetMap's address search and needs internet. Four **online maps** are there from the start: **Street map** (OpenStreetMap), **Topographic map** (OpenTopoMap, with contour lines and trails), **Dark map** and **Satellite** (Esri). Choose one in the list at the top of the map. What you look at is saved on Ready (on the SD card, if its data is there), for each map separately, and every browser and phone that reaches Ready can show it without internet. You can zoom in on any map as close as you want: past the detail it has, its picture is enlarged and gets blurry. The map opens on where you are when your position is shown (**Show my position** is remembered on each device), and around your home when it is not known. To save more at once, use the download button on the map and pick the zoom levels. In the Android app (1.74 or later), tap the map's name, then the download button next to a map to copy all Ready has of it to the phone, so it also works away from home. **Clear saved areas of this map**, under the list of maps, frees the space on Ready. Saved areas are not in Home Assistant backups. Until version 1.77 each browser kept its own areas: open **Offline maps** once in each of them, and they are moved to Ready. The star next to a map in the **Maps** list makes it the one the page opens on. **To plan a route**, tap the route button on the map (on a PDF: **Plan a route**), then where you start and where you are going. Ready follows the roads drawn on the map, by car or on foot, without internet, on any map that knows its position. Drag the line to go another way, tap a point to remove it, or use **Draw** to trace a part by hand; red stretches are not on a road it recognised. If your map uses unusual colours, use **Road colour** and tap a road. For long trips, add stops along the way. Save the route to keep it in your plan, or export it as GPX. Ready does not know about one-way streets, closed roads or bridges, so check a route before you rely on it. **Show my position** uses live GPS when Ready is opened in a browser over https (for example through Home Assistant with SSL). The Home Assistant app may not share GPS with the pages it shows; the map then shows where Home Assistant last saw your phone, and how long ago. For that, location must be on in the Home Assistant app, and your user and phone linked to a person under **Settings → People**. That is only your own phone, and it needs a connection to Home Assistant.

**To see each other on the map**, each person turns on **Share my position** under **People** on **Offline maps** and gives a name. Everyone who can open Ready then sees them, in a browser or the Android app, with a circle that shows how precise the position is. Tap a person for their coordinates or to plan a route to them. A browser shares only while Ready is open; Ready's own Android app (1.54 or later) also shares while it is closed, and is the most precise. Inside the Home Assistant app, the position shared may be the last one Home Assistant knows, which can be older and less precise. Ready keeps only the latest position of each device, and deletes it when that person stops sharing or after 24 hours without news. Positions are not in the JSON export, but a Home Assistant backup can hold the latest ones.

## Messages

**Messages** (menu → Plan) is for writing to the whole family or to one person, with pictures and files up to 10 MB, from a browser or Ready's Android app (1.60 or later). Choose your name once on each device, the same one on all of yours. Ready has no accounts, so anyone who can open it can pick any name and read that person's messages.

**Places:** the pin button sends a waypoint, a meeting point, where you are, coordinates, or a spot you choose on the map. On **Offline maps**, tap a place or any spot, then **Send in Messages**. Whoever gets a place can open it on the map or save it as a waypoint. "Where I am" sends your position once, to those you write to.

**Reactions:** tap the smiley under a message to react to it, and your reaction again to take it back. Phones need the Android app 1.73 or later; older ones show places and reactions as codes.

**What is new** shows on the dashboard, with who wrote, and as a red number or dot in the menu. What you read on one device is read on all devices with your name (Android app 1.72 or later).

**Notifications in a browser:** open **Messages** and tap **Turn on notifications**, once in each browser. This needs a secure (https) address. They come while Ready is open, also in the background. When you open Ready at its own https address, not through Home Assistant's menu, they can also come while Ready is closed. The maker of your browser (Google, Apple, Mozilla or Microsoft) then delivers them, so Ready and your device both need internet; the text is encrypted, and only your browser can read it. On an iPhone or iPad, first add Ready to the Home Screen. The Home Assistant phone app shows none: use Ready's Android app.

**Notifications on Android** also come while the app is closed (1.71 or later), within about 15 minutes, or within seconds with **Instant alerts** in its settings.

**Without internet:** the Android app can also send messages, positions and small pictures through a MeshCore radio. Connect the radio in the app, under **Messages**. Every phone gets the family's key from here. For a phone that cannot reach Ready, open **Messages → Family key → Show the QR code** here and scan it in the app (1.70 or later) under **Messages → Nearby phones → Scan the key**. Show it only to your family: whoever has the key can read what is said by radio and between nearby phones. When a phone with a radio reaches Ready, what the family said over the radio appears here too. What you write in a browser goes to phones that can reach Ready, not over the radio.

Ready keeps the latest 5,000 messages and 300 MB of files. They are in Home Assistant backups, not in the JSON export, and the assistant does not see them.

## Field tools and radio

**Field tools** (menu → Tools) has offline calculators (water treatment, units, power and solar, rationing, coordinates and MGRS, sun and moon, vehicle range), an antenna builder with directions, and reference cards (add your own with **Add card** on the Reference tab). **Comms & radio** exports your contacts (vCard for phones and address books, CSV, text, Markdown, JSON), keeps your channel plan, imports and exports CHIRP CSV files for programming radios, and holds a check-in schedule. Check the licensing rules for your country before you transmit: in the US, GMRS and amateur radio need a license.

## Home Assistant sensors

On **Settings → Home Assistant sensors**, link sensors to the plan. Ready reads them through Home Assistant's API (the app asks for API access, so there is nothing to set up) about once a minute:

- **Power station charge** (a battery % sensor) keeps that station's charge up to date.
- **Temperature** or **level** sensors (freezer, fridge, water tank, propane) raise an alert on the dashboard and the **Alerts** page when they go outside the range you set.
- **Alarm** (an on/off sensor: water leak, smoke, CO, gas, a door) raises an urgent alert when it turns on. It is read every 10 seconds.
- **Air pressure** (a barometer) warns when the pressure falls fast, a sign that a storm is coming. Ready reads the last 3 hours from Home Assistant's history, so the trend is there right after a restart.
- **Grid power** (an on/off or voltage sensor) alerts you to an outage and can turn on crisis mode for a scenario after the number of minutes you choose. Pick a sensor that keeps working during an outage (on a UPS or battery). It is read every 10 seconds.

The Ready Android app (version 32 or later) can notify your phone of these alerts: see its **Settings → Reminders & notifications**. It checks about every 15 minutes, or keeps a connection open to get them within seconds with **Instant alerts**. The phone must be able to reach Ready.

## Generator test runs

Ready reminds you to test-run each generator. It follows the interval of your recurring task for it on **Tasks** (for example "Run generator under load", repeated every 365 days). To set it on the generator itself, edit the generator on **Power** and fill in **Test run every (days)**; 0 turns the reminder off. Without either, it is every 30 days.

## Printing

In the Home Assistant Android app, which cannot open the print dialog, **Save PDF** on **Print binder** (and the print buttons on lists, scenarios and **Documents**) saves a PDF to Downloads instead; print it from there.

## When the server is down

Ready runs on your Home Assistant, so it is unreachable when Home Assistant is off or the home network is down. On **Print binder**, use **Offline copy for phones** to save the whole plan as one file that opens in any browser without Ready. It includes the reference cards and the Field tools calculators. Pick **Markdown** or **Plain text** next to the button for a copy to keep in a notes app or open on a basic device (those leave out the calculators). Keep it on every phone, and save a new copy after big changes. It contains your household's personal and medical details.

**A phone can stand in for Ready** (Android app 1.69 or later): someone taps **More → Stand-in Hub → Stand in for the Hub** in the app, and the family's phones keep their plans the same through that phone, over the home network or directly from phone to phone. When Ready is back, the changes arrive here by themselves, each of them once. Each phone must have synced with Ready 1.68 or later once before you need this. Browsers cannot use a stand-in.

## The Android app

**Share nearby** (menu → Tools; on a phone, **More → Share nearby**) keeps a copy of Ready's Android app here, so that phones can install it without internet. Ready gets it by itself when it starts (about 50 MB), and replaces it when a newer version is out (it looks every 6 hours). Without internet, it keeps the copy it has. The copy is not in Home Assistant backups; it is fetched again after a restore. Inside Home Assistant, the download works on phones that are signed in to Home Assistant. For other phones, turn on [direct access](#direct-access-optional) and scan the code shown on that page at the direct address: the page it opens needs no passcode, and has only the app.

## Official alerts

On the **Alerts** page (menu → Overview) or in **Settings → Home location**, choose the US National Weather Service or Environment Canada to get official weather and emergency alerts for your home every 10 minutes. They show at the top of the dashboard, with those of your Home Assistant sensors, and in full on the **Alerts** page, next to the current reading of each sensor. **Mark as read** makes one step back, for the whole household, until it changes or comes back. Ready sends only your home location, rounded to about 1 km, to that service. The Ready Android app (version 1.38 or later) can also follow the alerts for where the phone is.

## Document vault and Google Drive

Open **Document vault** in the sidebar and choose a vault password (separate from Home Assistant). Add scans or photos
of passports, insurance policies, prescriptions and so on, either there or with the upload button on a document in
**Documents**. A file can be linked to several documents (a single print-out with your contacts and medical lists, say); each linked document counts as backed up digitally. Adding files does not need the password;
opening, downloading or deleting them does. Files can be up to 4 GB; large files are stored in your Home Assistant data
folder and count toward its disk space and your backups. The vault locks itself after 10 idle minutes. **A lost vault password
cannot be recovered.**

To keep an offline copy of Google Drive folders, create a service account in Google Cloud (enable the Google Drive
API, then create a JSON key), share each folder with the service account's email as Viewer, and connect them under
**Document vault → Google Drive sync** (use **Add a folder** for each extra one). Ready copies the folders into the vault on a schedule (every 24 hours by
default); Google Docs are saved as PDF. Files deleted from Drive stay in the vault.

## The AI assistant (DeepSeek)

In **Settings & AI** choose one of:

- **Sign in with DeepSeek** — uses your DeepSeek account and credits.
  1. Click **Sign in with DeepSeek** and approve in the tab that opens.
  2. DeepSeek then sends that tab to `http://127.0.0.1:8787/oauth/callback?...`, which shows an error such as "This site can't be reached". That is expected: the address is meant for an app running on your own computer.
  3. Copy the full address from that tab and paste it into Ready, then click **Finish sign-in**.

  This sign-in follows the protocol of DeepSeek's own Harness app, which DeepSeek hasn't published, so it can stop working at any time. If it does, use an API key.
- **API key** — create one at platform.deepseek.com and paste it in.

Once connected, every device using Ready shares the same assistant connection.

**Models.** The **Model** and **Photo model** lists show the models DeepSeek offers your sign-in or API key. Use the refresh button next to **Model** to ask DeepSeek again, for example after a new model is released. If DeepSeek cannot be reached, the last list it sent is kept.

**Custom instructions.** Under **Settings → Assistant → Custom instructions**, write what the assistant should know or do in every chat: your situation, the language to answer in, how long answers should be. The Ready Android app (version 23 or later) shares the same text. The assistant cannot change it itself.

**Conversations.** The history button lists your conversations; you can switch between them while others keep working. Buttons elsewhere in Ready that ask the assistant something ("What should I do next?", "Find gaps") start a new conversation. If you send messages while the assistant is busy, they wait and are sent together when it finishes.

**Edit and retry.** The pencil under a message you sent puts it back in the text box, with its photos and documents, to change and send again; the arrow asks for a new answer to the same message. Either way the new answer replaces the old one and everything after it. Changes the assistant already made to your plan stay: use **Undo these changes** first if you don't want them made twice.

**Photos.** Click the camera button in the assistant (or drag a picture in, or paste it) to attach up to 4 pictures: JPG, PNG, WebP, GIF, HEIC (iPhone and Samsung), AVIF, TIFF, BMP or SVG. They are made smaller and converted on your device before they are sent.

**Documents.** Click the paperclip in the assistant (or drag a file in, or paste it) to give it a PDF, Word (`.docx`) or text file: an insurance policy, a manual, a contact sheet. It reads the text and adds what is useful to your plan. Text is read on your device, so a scanned PDF with no real text needs to be sent as photos instead.

**Internet.** The assistant can search the web and read public pages for facts like shelf life or local guidance. It cannot reach devices on your home network, including Home Assistant itself. Switch this off under **Settings → Assistant → Internet access**.

If web searches keep failing, DuckDuckGo (the default) is probably blocking them. Under **Settings → Assistant → Web search**, switch to **Brave Search** (needs a Brave Search API key), **Google** (an existing Google API key and Programmable Search Engine ID) or **SearXNG** (your own server; enable `json` under `search: formats` in its `settings.yml` and turn its `limiter` off). The SearXNG address you enter may be on your home network; that is the only local address the assistant's searches can reach. Use **Test search** to check it.

## Options

| Option | Description |
|---|---|
| `passcode` | Only needed for direct access (below). Leave empty to use Ready only through Home Assistant. |
| `sd_card` | The partition of an SD card or USB drive for Ready's data. See **Use an SD card or USB drive** above. |

### Direct access (optional)

By default Ready is only reachable through Home Assistant, which handles sign-in. To also reach it at `http://<home-assistant>:8787` (for example as a home-screen app on a phone without the Home Assistant app):

1. Set a long **passcode** in the Configuration tab.
2. In the **Network** section, enter `8787` for the port.
3. Restart the app.

Without a passcode, direct access stays off even if you set the port. Direct access is plain HTTP: use it only on your home network.
