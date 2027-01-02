# Changelog

## 1.78.0

**Saved map areas are on Ready, for everyone**
- What you save of the **Street**, **Topographic**, **Dark** and **Satellite** maps is now kept on Ready (on the SD card, if that is where its data is) instead of in each browser. Every browser shows what any of them saved, without internet, as long as it can reach Ready.
- **Open Offline maps once in each browser where you saved maps before.** What it has is then sent to Ready, and removed from the browser only once Ready has it. Keep the page open until the message about sending, under **Maps**, is gone.
- Areas the Android app or this page could already take from Ready are there at once: nothing needs to be downloaded again.
- **Clear saved areas of this map** now clears them for every browser.

## 1.77.1

**Maps and books are found again after changing the SD card**
- If Ready was started before everything was copied to a new card, it marked the maps, Kiwix archives and books of the **Library** as gone and wanted to download them again, even once the files were there. It now uses the files that are back: by itself when it starts, or when you tap **Resume**.
- Very large archives whose text you had made searchable need that turned on again.

## 1.77.0

**Zoom in on manuals, documents and pictures**
- PDFs zoom with two fingers, a double tap, or Ctrl and the mouse wheel, besides the buttons. What you zoom in on stays in place, small print stays sharp, and you can go up to 8 times as large. Move over the page with a finger or by dragging with the mouse; a swipe at the edge still turns the page. It also works inside the Home Assistant app.
- Photos of receipts and warranties, pictures in the **Library**, in **Messages** and in the assistant's chat open over the whole screen, where they zoom the same way.
- The text of saved emails and text files can be made larger with two fingers or the new buttons.
- A very short text file is shown, instead of loading without end.
- The Android app does the same from 1.91.

## 1.76.0

**Share nearby is in the menu**
- Giving the Android app to a phone now has its own page, **Share nearby**, in the menu under **Tools** (on a phone: **More → Share nearby**), as in the Android app. Scan the code there with the other phone; no internet needed. It was deep in **Settings**, which now has a button to it.

## 1.75.0

**The Android app is always here to hand out**
- Ready now gets a copy of its Android app (about 50 MB) by itself when it starts, so phones on your network can install it without internet. Before, you had to press a button in **Settings → Android app** first.
- It looks for a newer version at each start and every 6 hours, and replaces the copy once the new one has arrived complete. Without internet, the copy it has keeps working, and Ready tries again by itself.

## 1.74.2

**Radio channels**
- **Export CHIRP CSV** (Comms & radio) numbers the channels from 1 instead of 0, as many radios have no channel 0. The Android app does the same from 1.90.

## 1.74.1

**Colours in the menu**
- The icons of the menu have the same colours as in the Android app, both in the menu on the side and on the **More** page of a phone. The Android app shows them on tablets too from 1.89.

## 1.74.0

**Offline maps open where you are**
- When your position is on, the map opens on you. When it is not known, it opens on your home, also for maps you added or downloaded, if home is on them. The Android app does the same from 1.87.
- **Show my position** is remembered on each device, and is on by itself where you already allowed Ready to use your location or share your position.
- The map stays put once you touch it, or when you open it for a certain place.

## 1.73.2

Fixes from a check of the whole app. Update the Android app to 1.78 too.

**Backups and undo**
- Restoring a backup no longer stops at one odd record, keeps the original dates, and takes large backups with photos (up to 500 MB). Backups and lists are complete, also with thousands of records.
- Undo brings back more of what was changed, and renaming a dropdown value also renames it in your defaults for new records.

**Forms**
- Fast taps on + and − all count, and changes reach the server in the order you made them. If saving fails, what you typed stays instead of disappearing.
- Numbers can be typed with a comma ("1,5"). A typing mistake in your home location shows an error instead of erasing it.
- Sensor limits can be negative or have decimals.
- "Today" is today where you are, not in London. In the evening it could be tomorrow.
- Changing a medication without changing the count no longer restarts its countdown.
- Running the setup wizard again starts from your current plan and only adds to it. It can also be cancelled.
- Text you type in Messages while another message is being sent is kept.
- Batteries still show under Power when you renamed their category.

**Alerts and sensors**
- One Home Assistant sensor that fails no longer hides the others.
- After you move your home, alerts for the old place go away at once.

**Files**
- A full disk while a manual is saved shows an error instead of stopping Ready.
- Files renamed or moved in Google Drive follow in the vault, and disconnecting during a sync works.
- The assistant can read long documents, receipts and emails to the end. A conversation interrupted in the middle of a change can go on.
- Uploads continue after a short loss of connection.

**Security**
- Many wrong vault passwords at the same moment now count one by one, so the lock cannot be avoided.
- Vault files and exports are never kept in the browser's cache.

## 1.73.1

- **Open map** in a message, and every other link to a place, now opens your default map (**Settings → Default map**, or the star next to a map). It used to open the first offline map that covers the place. If the place is outside your default map, an offline map that covers it still opens instead.
- Update the Android app to 1.76 for the same fix there.

## 1.73.0

- **Send places in Messages.** The pin button next to the message sends a waypoint, a meeting point, where you are, coordinates, or any spot you choose on the map, with or without a text ("Join me here"). Whoever gets it can open it on the map or save it as a waypoint.
- **From the map too.** Tap a place or any spot on **Offline maps**, then **Send in Messages**. No waypoint is needed.
- **Emojis and reactions.** The smiley button adds emojis to a message. The one under a message reacts to it; tap your reaction again to take it back. Between two people, you react to what the other wrote.
- Coordinates that somebody types in a message open on the map.
- Update the Android app to 1.73 on every phone. Older versions show places and reactions as codes, such as "r:65e4:00".

## 1.72.0

- **Notifications of messages in your browser.** Open **Messages** and tap **Turn on notifications**, once in each browser. They come while Ready is open, also in the background. With your own https address they can also come when Ready is closed; that needs internet. On an iPhone or iPad, first add Ready to the Home Screen. Browsers only allow notifications on a secure (https) address.
- **What you read on one device is read on all of them.** Unread messages, and their notifications in an open Ready, go away on every browser with your name, and on phones with the Android app 1.72 or later.
- Somebody who uses Messages for the first time no longer sees everything the family wrote before as unread.

## 1.71.0

- **Phones can take the online maps from Ready.** The street, topographic, dark and satellite maps you look at or save in a browser are now also copied to Ready. With the Android app 1.74 or later, phones take those areas from Ready instead of the internet, also when the internet is down, and can copy a whole map at once: on the app's **Offline maps**, tap the map's name, then the download button next to a map.
- Areas you saved before are sent when that browser next opens **Offline maps**. Leave the page open a while if you saved a lot.
- The copy takes space on Ready's disk, and stops growing when less than 500 MB is free. To delete it, use **Clear Ready’s copy** under the list on **Offline maps**. Home Assistant backups leave it out.

## 1.70.0

- **Unread messages on the dashboard.** A card shows who wrote and the latest message of each conversation; tap one to open it. It goes away once you have read them in that browser.
- Fixed: after the page was reloaded, a browser could stop getting messages and showed none as unread until you chose your name again.
- On a phone, a red dot on **More** now also stands for unread messages, not only for alerts.
- With the Android app 1.71 or later, phones also notify of messages when the app is closed and its reminders are off.

## 1.69.0

- **The family's key as a QR code.** On **Messages**, tap **Family key** (it was **MeshCore channel**), then **Show the QR code**. A phone that cannot reach Ready scans it in the Android app 1.70 or later, under **Messages → Nearby phones → Scan the key**, instead of typing the key. Phones that reach Ready still get the key by themselves. Show the code only to your family: whoever scans it can read what the family says by radio and between nearby phones.

## 1.68.0

- **Hand out the Android app from Ready.** Under **Settings → Android app**, get a copy of the app once. From then on, phones on your network can install it from Ready by scanning a code, also when the internet is down. The copy is updated daily while there is internet. That page needs no passcode: it has only the app, and nothing of your plan.
- **When Ready is out of reach, a phone can stand in for it.** With the Android app 1.69 or later, someone taps **Stand in for the Hub** on their phone, and the family's phones keep their plans the same through it, over the home network or directly from phone to phone. Once Ready is back, the changes arrive here, each of them once. Update Ready and let every phone sync with it once before you need this.
- The same picture sent by several phones is kept once.

## 1.67.0

- **Messages.** Write to the whole family or to one person, and send pictures and files up to 10 MB, on the new **Messages** page (menu → Plan) in a browser or in the Android app. Choose your name once per device; use the same name on all of yours.
- **Without internet, by MeshCore radio.** With the Android app 1.60 and a MeshCore radio, phones also send each other messages, positions and small pictures by radio. What the family says over the radio appears here too, as soon as one of those phones reaches Ready. Ready gives every phone the same key for the family's channel, so there is nothing to type.
- People who share their position by radio show on **Offline maps** as well, unless they chose to share by radio only.
- Ready has no accounts: anyone who can open it can pick any name and read that person's messages.

## 1.66.0

- **Maps in the Library are now offline maps.** Download a map in the **Library** (search the Kiwix catalog for "maps" and your country) and it is in the list on **Offline maps**, with your places, your position and the route planner. Opening it in the Library opens it there. It works without internet and shows street and place names, in the light or dark look of the app.
- Maps you already downloaded work too: no need to download them again. The same goes for MBTiles, PMTiles and GeoPDF map files added to the Library.
- Searching the Library for a town finds it in your maps and opens the map there.
- Rename or delete such a map in the Library: the **i** button on its card shows its details.
- Update the Android app to 1.59 for the same there.

## 1.65.0

- **LibreTexts textbooks open in the Library.** The Kiwix archives of LibreTexts (medicine, biology, chemistry, workforce skills and more) now show their shelves, books and pages, with pictures, and their text can be searched. Look for "LibreTexts" in the Kiwix catalog under **Library → Add**.
- Their formulas are shown as simple text, such as (a+b)/2 or H₂O. Complex ones, such as large tables of equations, can be harder to read. Interactive exercises and embedded videos are not shown.
- If you downloaded a LibreTexts archive before this version, its pages open now, but to search their text you need to delete it and add it again.
- Update the Android app to 1.58 for the same there.

## 1.64.0

- **Video channels in the Library now play.** Kiwix archives of YouTube channels (Urban Prepper, Canadian Prepper and others) only said "Please enable JavaScript", in the preview and after downloading. Ready now lists their videos and plays them. Archives you already downloaded work too: no need to download them again.
- **Project Gutenberg archives open** on their list of books instead of the same message.
- A few archives are apps made entirely of scripts (PhET simulations, Kiwix maps, freeCodeCamp, LibreTexts). Ready never runs scripts from downloaded files, so it still cannot show them, but the **Preview** now says so clearly before you download. The free Kiwix app can open them.
- Update the Android app to 1.57 for the same there.

## 1.63.1

- **Saving a map area stops when the map service refuses.** After 20 refused tiles in a row, **Save this area offline** on **Offline maps** now stops and tells you, instead of asking for all the others and risking a longer block. The tiles already saved are kept: wait a few hours, then save the area again to get the rest.

## 1.63.0

- **Save even bigger map areas.** **Save this area offline** on **Offline maps** now takes up to 10,000 new tiles at a time instead of 2,000. That can be a few hundred MB. Save only what you need: the map services do not allow bulk downloads and may block your connection if you take too much.

## 1.62.0

- **See each other on the map.** On **Offline maps**, under **People**, turn on **Share my position** and give your name: everyone who can open this Ready then sees you on their map, in a browser or the Android app, within a few seconds of each move. The circle around a person shows how precise their position is. Tap a person for their coordinates or to plan a route to them.
- Sharing is off until you turn it on, on each device. Positions are as exact as the device gives them. Only the latest one is kept: it is not part of your plan, its exports or its history, and the assistant doesn't see it. It is deleted when you stop sharing, or after 24 hours without news.
- A browser shares only while Ready is open, over https. The Android app also shares while it is closed: update it to 1.54.

## 1.61.0

- **Keep Ready's data on an SD card or USB drive.** The new **Settings → Storage** moves everything (plan, vault, maps, manuals and library) to a card, uses it from then on, and can move it all back. You can keep using Ready while the files are copied; it closes for a few minutes at the end, and the old files are deleted only once Ready runs from the new place.
- To set it up, put the card in, choose its partition under **SD card or USB drive** in the app's **Configuration** tab in Home Assistant (turn on **Show unused optional configuration options**), and restart the app. The card must be formatted as ext4 (best) or exFAT. Ready does not erase it.
- If the card is missing, Ready says so and waits for it instead of starting empty. A daily copy of your plan stays inside Home Assistant, so you can go on without the card.
- **Home Assistant backups do not include the maps, manuals and library while they are on the card.** They do include the daily copy of your plan.
- Ready now asks Home Assistant for permission to mount drives, which it uses only for the one you choose.

## 1.60.0

- **Zoom in on maps as close as you want.** On **Offline maps**, every map now zooms in until the screen shows only a metre or two. Past the closest detail a map has, its picture is enlarged, so it gets blurry but never stops or goes blank. Update the Android app to 1.53 for the same there.
- Map PDFs zoom in to 100 times the page width instead of 8, and zooming keeps the middle of the view in place.
- In a map file you added, places without close-up tiles now show the closest zoomed-out picture, enlarged, instead of an empty square.

## 1.59.1

- **Alerts marked as read stay read after a restart.** Restarting Ready forgot which weather and emergency alerts you had marked as read, in browsers and on connected phones. Update the Android app to 1.52 as well.
- An alert from a home sensor also stays read while Home Assistant restarts or the sensor is unavailable. It is unread again only if it ends and comes back.

## 1.59.0

- **Save bigger map areas.** **Save this area offline** on **Offline maps** now takes up to 2,000 new tiles at a time instead of 400. Tiles already saved still don't count. Save only what you need: the map services do not allow bulk downloads and may block a connection that takes too much.

## 1.58.2

- **Saving a map area is faster.** **Save this area offline** on **Offline maps** now downloads up to 12 tiles at once instead of 2. For the **Dark map** and **Satellite**, browsers allow about 6 at once.
- A slow tile no longer stops the whole area as quickly: each one now gets 30 seconds instead of 10.

## 1.58.1

- Brings back the progress bar above the map while an area is saved (new in 1.57.2), which was missing from 1.58.0.

## 1.58.0

- **Go to coordinates on the map.** On **Offline maps**, tap the new magnifier next to the map's name and type or paste a position. A pin shows the spot, and from it you can add a waypoint or meeting point, set home or plan a route. It works without internet.
- **Write the position the way you have it:** `45.5017, -73.5673`, `42.36N 71.06W`, `45°30'06"N 73°34'02"W`, `45 30.1 N 73 34.0 W`, MGRS (`18T XR 11928 39683`) or UTM (`18T 611929 5039684`). Ready shows how it understood it before you go there.
- You can also type an address there; that needs internet and asks OpenStreetMap.
- **Waypoints and meeting points have one Position field** that reads all of these, instead of separate latitude and longitude numbers.
- **Field tools → Coordinates** understands more ways to write latitude and longitude, and now refuses unclear ones instead of guessing. **Show on map** there now puts a pin on the spot.

## 1.57.2

- **See an area being saved without scrolling.** On **Offline maps**, the progress bar and its **Stop** button are now right above the map instead of in the list of maps, which is far below it on a phone. They stay in sight while you scroll the map, and show in fullscreen too.

## 1.57.1

- **Make the map as wide as you like.** Drag its right edge or corner past the panel on the right: the panel moves below the map, which can fill the whole width of the window. Drag it back, or double-click the edge, to have the panel beside it again.

## 1.57.0

- **Three more maps.** Besides the street map, **Offline maps** now has a **Topographic map** (OpenTopoMap: contour lines, trails and relief), a **Dark map** and **Satellite** pictures (both Esri).
- **Choose the map on the map itself**, in the list at its top. It also works in fullscreen, lists your own maps too, and going from one online map to another stays at the same place.
- Each of them works like the street map: what you look at is saved in this browser and shows without internet, the download button saves the area on screen, and routes can be planned on it. For routes, the street map is recognised best; on the others, show Ready what a road looks like with **Road colour**.
- The star, or **Settings → Default map**, makes any of them the one that opens first. The Android app has the same maps from version 1.44.
- The space used is shown for each map, and each can be cleared on its own. What you had saved of the street map is kept.

## 1.56.0

- **Read alerts are shared.** An alert marked as read, on the dashboard, on the **Alerts** page or in the Ready Android app (version 1.43 or later), is now read everywhere: in every browser and on every phone connected to this Ready. Before, each browser and phone kept its own list. Alerts you had already marked show as unread once more.
- A phone no longer notifies of an alert that someone already marked as read. It is news again for everyone if it gets worse, or ends and comes back.

## 1.55.0

- **Alerts have their own page.** Open **Alerts** in the menu, right under Dashboard, as in the Android app (on a phone: **More → Alerts**). It shows official weather and emergency alerts in full, your home sensor alerts, and the current reading of each linked sensor, barometer trend included.
- The menu shows how many alerts you have not read yet. On a phone, a red dot on **More** tells you there are some, and the **More** page now also shows how many tasks are overdue and supplies expired.
- **Check now** asks the weather service and your sensors right away, and you can choose the weather service on the page itself.
- Alerts stay at the top of the dashboard; tapping one opens the new page. In **Field tools**, the **Weather & alerts** tab is now **Heat & cold** and keeps the heat index and wind chill calculators.

## 1.54.0

- **Mark alerts as read.** Tap ✓ next to a weather, emergency or home sensor alert on the dashboard, or **Mark as read** in **Field tools → Weather & alerts**. It then shrinks to one quiet line on the dashboard; tap that line to see it again or to mark it as unread.
- A read alert stands out again if it gets worse (a watch becomes a warning), if its area changes, or if it ends and comes back.
- Each browser remembers its own, so marking a water leak as read does not hide it from the rest of the household. The Android app has the same from version 1.42.

## 1.53.1

- **Suggestion lists are readable on phones.** In the Home Assistant app on Android, the list under some fields was see-through and appeared over other text. It now opens right under its field with a solid background. This covers the crisis log (who, where, channel), check-in channels, Home Assistant sensors, library categories and the groups of kit templates.
- These lists now show every choice when you open them, even if the field is already filled in. You can still type anything else.

## 1.53.0

- **Advisories now notify too.** Weather advisories, such as blowing snow or frost, are shown in yellow and sent to phones with the Ready Android app, like watches and warnings. Before, Canadian advisories and minor US ones only showed on the dashboard. Statements still only show.

## 1.52.0

- **Alerts are at the top of the dashboard.** Official weather and emergency alerts and Home Assistant sensor alerts now have their own card, the most serious first. Before, they were at the end of **Needs attention**, where a long list could hide them.
- When there are none, the dashboard says so and when it last checked. If official alerts are off, it links to where to turn them on.
- **Needs attention** now lists the most serious items first.
- The Android app (version 1.38 or later) can also alert you for **where you are**, not only for home.

## 1.51.0

- **Look inside before you download.** In **Library → Add**, suggestions, Kiwix catalog results and web addresses now have a **Preview** button. It opens the book, guide or archive in Ready's reader straight from its web site, even when the whole file is many gigabytes: read pages, follow links and look up titles, then tap **Download** if you want to keep it. Nothing is saved until then.
- A preview also tells you when Ready cannot read an archive, before you spend hours downloading it.
- Previews need internet. The first page of a large archive can take several seconds.
- The Android app has the same button from version 1.37.

## 1.50.0

- **Search receipts and warranties too.** The search box on **Manuals & warranties** now looks inside receipts, warranties and saved emails as well as manuals, and opens the page it found. A photo is found by what is written on its page in Ready: the store, serial or order number, coverage, details and notes.
- The assistant's search covers them too, so you can ask "where is the receipt for the water filter?".
- The Android app (version 1.36 or later) shows these results as well, including for files that are not saved on the phone.

## 1.49.1

- **Vault downloads:** opening or downloading a large vault file over a slow connection no longer fills the log with "possible memory leak" (MaxListenersExceededWarning) messages.

## 1.49.0

- **New Library page** (menu → Stock). Keep books, guides and whole offline encyclopedias on your server and read them without internet: **PDF, EPUB and Kiwix (ZIM) files**, plus pictures, audio, video and text. Ready opens Kiwix archives itself; you don't need a Kiwix server.
  - **Add** offers a list of free picks (first aid, water, food, repair, reference), the whole **Kiwix catalog**, any web address, or an upload from your device. Downloads continue where they stopped after a cut or a restart, and can be paused.
  - **Search** looks through the text of everything at once, down to the page of a PDF. Archives over 500,000 pages or 4 GB are searched by title until you tap **Make the text searchable**.
  - The assistant can search and read the library and links to the page it used.
  - This is separate from **Manuals & warranties**, which stays for the equipment you own.
  - Home Assistant backups leave Kiwix archives out, because they can be many gigabytes. After a restore, **Resume** downloads them again. PDFs and EPUBs are in the backup.
- **Recovery & claims** (button on **Scenarios**): a recovery checklist by phase (first 24 hours, week, month, year) and a log of claims and expenses with amounts, reference numbers and follow-up dates. The dashboard reminds you when a follow-up is due.
- **Stay or go** (on **Scenarios**): decide now what makes you leave, who decides, where you go and your backup, the room you stay in, and when you last drove the route. It prints with the binder.
- **Two new scenarios:** cyberattack or payment outage, and stranded or lost.
- **Start tonight:** the setup wizard now ends with eight free things to do in one evening. Already set up? Add it from **Lists & kits**.
- **Seven new reference cards:** stroke, heart attack, seizure and severe allergy; when regular care is interrupted; helping someone in distress; radiation; chemical release; what not to do; lost or stranded.
- **New lists:** digital hardening, renters, disability and access needs, and older people living alone. **New recurring tasks:** an offline look-up drill and a yearly digital check-up.

## 1.48.0

- **Generator test runs follow your own schedule.** The reminder was always every 30 days. It now follows your recurring task for the generator (like "Run generator under load"), or **Test run every (days)** on the generator itself (**Power** → your generator). 0 turns it off. Each generator shows how often and when the next run is.
- **Water leak, smoke, CO and other on/off sensors.** Under **Settings → Home Assistant sensors**, link one as **Alarm**: it raises an urgent alert when it turns on. Before, on/off sensors other than grid power could not raise an alert.
- Alarms and grid power are now read every 10 seconds instead of every minute.
- The Ready Android app (version 32 or later) can now get these alerts within seconds, with **Instant alerts** in its settings.

## 1.47.2

- **Street map: smoother to move around.** Saved parts of the map now show right away while you drag or zoom, even while other parts are still downloading, and no longer fade in.
- **Street map:** saved areas older than a month are now all refreshed when you view them with internet. Before, only a couple of tiles were refreshed each time you looked. The saved map still shows first, without waiting for the internet.

## 1.47.1

- **Offline maps: "Show my position" now works in the Home Assistant app.** That app may refuse live GPS to the pages it shows, which gave "Location permission was denied". The map now shows where Home Assistant last saw your phone, and how long ago. Location must be on in the Home Assistant app, and your user and phone linked to a person under **Settings → People**. For live GPS, open Home Assistant in your browser over https.
- When location is refused, the button no longer stays on "Locating…", and the message says what to do.

## 1.47.0

- **Custom instructions for the assistant.** Under **Settings → Assistant → Custom instructions**, write what the assistant should know or do in every chat: your situation, the language to answer in, how long answers should be. The Ready Android app (version 23 or later) shares the same text.

## 1.46.1

- **Maps:** closing the route planner now asks first when the route has changes that are not saved.

## 1.46.0

- **Plan a route on any of your maps, without internet.** On **Offline maps**, tap the new route button on the map (or **Plan a route** in the Routes card), then tap where you start and where you are going. Ready follows the roads it sees drawn on the map, so it works on the street map, your MBTiles and PMTiles, and map PDFs that know their position (GeoPDF), by car or on foot. You can also tap a place and choose **Route to here**.
- **Correct it by hand.** Drag the line to go another way, drag or tap its points to move or remove them, or use **Draw** to trace part of it with your finger. Stretches that are not on a road Ready recognised are shown in red.
- **Maps in other colours.** If no roads are recognised, use **Road colour** and tap a road once: Ready remembers that map's colours on this device.
- **Save routes** with a name and notes, and export them as GPX for other navigation apps. They also sync with the Ready Android app (version 22 or later).
- Ready only sees the picture of the map: it does not know about one-way streets, closed roads, or roads that cross on a bridge without meeting. Check a route before you rely on it.

## 1.45.0

- **Edit or retry a message in the assistant.** Each message you sent has a pencil (**Edit message**) and an arrow (**Retry message**), and answers have a **Retry** button, like in the Ready Android app. Editing puts the message back in the text box with its photos and documents, so you can change, remove or add any of them. The new answer replaces the old one and everything after it. Changes the assistant already made to your plan stay unless you undo them first.
- **The assistant says why a message could not be sent**, instead of the message just disappearing.

## 1.44.3

- **Fix: moved waypoints stayed where they were on the map until you reloaded the page.** On **Maps**, a waypoint linked to a meeting point now moves as soon as you save it.
- **Fix: changes made elsewhere could be missed.** Edits from another device, the assistant or the Android app now show up within seconds even when a proxy holds back the live connection, and after your phone or computer was asleep. The Ready Android app (version 20 or later) also uses this to follow the Hub while it is open.

## 1.44.2

- **The street map opens around your home.** On **Maps**, the street map now starts centered on your home, zoomed to the area around it, instead of showing the whole world. Set your home by clicking the map or under **Settings → Home location**.

## 1.44.1

- **Fix: 1.44.0 was published without all of its changes.** Skip it and install this version: it has everything listed under 1.44.0 and 1.43.0.

## 1.44.0

- **Fix: photos sent from the Ready Android app were refused.** Any photo, even a JPG, got "Photos must be JPEG, PNG, WebP or GIF". Updating Ready fixes this for the Android app you already have.
- **The assistant takes more kinds of pictures.** Attach HEIC and HEIF (iPhone and Samsung photos), AVIF, TIFF, BMP and SVG as well as JPG, PNG, WebP and GIF. They are converted on your device before they are sent. This also works for **Scan photo** on Supplies, photos of supplies and household members, and **Read with the assistant** on a HEIC receipt.
- **Fix: a photo whose type the phone or browser did not report was refused.** Ready now looks at the file itself. If one of several photos cannot be read, the others are still attached.

## 1.43.0

- **Edit and retry assistant messages from the Android app.** The Ready Android app (version 18 or later) can now edit a message you sent or ask for a new answer. The conversation on the Hub is cut back to that point too, so the assistant no longer sees the replaced messages.

## 1.42.0

- **The street map works offline.** On **Maps**, the OpenStreetMap street map is now saved on your device as you look at it, and shows without internet. Zoom in past what was saved and it is enlarged, blurry but not blank. Saved areas are refreshed monthly.
- **Save an area of the street map.** The download button on the map saves the area on screen for the zoom levels you pick. The Maps list shows how much is saved, with a button to clear it. What you save stays in that browser: it is not shared with your other devices or the Android app.
- **Open on the street map.** Tap the star next to **Street map** (or use **Settings → Home location → Default map**) to open it by default, now with or without internet.
- **Tap a place on the map to edit, delete or move it.** A small window opens with **Edit**, **Delete**, **Move** and **Close**. Places only move after you choose **Move**, so the lock button is gone.

## 1.41.0

- **Choose your default map.** On **Maps**, tap the star next to a map (or next to the online map) to open it by default; tap it again to go back to automatic (the first offline map). It is also under **Settings → Home location → Default map**. A link to a place still opens an offline map that covers it. The Ready Android app has the same choice on its map screen.

## 1.40.0

- **Log generator test runs.** On **Power & batteries**, each generator shows when it was last run, with a **Log run** button that records a run today (you can also set the date when editing it). Ready reminds you on the dashboard when a monthly test run is due. The Ready Android app's **Log run** now syncs with the Hub instead of being lost.

## 1.39.2

- **Fix: the assistant chat no longer pulls you down while you read.** Scroll up during an answer to reread earlier messages and the chat stays where you are; scroll back to the bottom (or send a message) and it follows the answer again.

## 1.39.1

- **Fix: scrolling stuck at the end of a manual's contents on a phone.** Once you reach the top or bottom of the **Contents** list, keep scrolling and the rest of the page moves, as it should.

## 1.39.0

- **Swipe through manuals.** On a phone, swipe left on a manual's page for the next page and right for the previous one. On a computer, the left and right arrow keys turn pages (not while you are typing in a box).
- **Fix: a manual's contents would not scroll on a phone.** The **Contents** list showed its first entries only; it now scrolls.

## 1.38.1

- **Manual pages fit the screen.** The PDF viewer now shows the whole page without scrolling. The fit button next to the zoom buttons switches to fit-width for small print, and back.
- **The whole table of contents shows.** On a computer, a manual's **Contents** list is no longer cut off halfway; the side column scrolls instead, with a visible scrollbar. On a phone the list keeps its own height, with a scrollbar that stays visible.

## 1.38.0

- **Manuals and warranties in a supply's details.** Opening an item on **Supplies** now shows its manuals, receipts and warranties at the bottom; tap one to open it. You can add a receipt or warranty from there, or ask the assistant to find the item's manual.
- **Fix: a manual's contents were hidden.** With a long summary, the **Contents** list on a manual's page was squeezed to a thin line. It now shows in full, right under the search box and above the summary.

## 1.37.0

- **From a supply to its manual or warranty.** On **Supplies**, an item with a manual shows a **Manual** link, and one with receipts or warranties shows a link coloured by its warranty (green while covered, yellow in its last month). Each opens the manual or document directly, or the item's section on **Manuals & warranties** when there are several. A power station or generator that is also a supply item counts too.
- **A tidier Manuals & warranties page.** Each piece of equipment is now one line with how many manuals, receipts and warranties it has and its warranty status. Tap it to unfold its documents.
- **And back to the supply.** Each line on **Manuals & warranties** has a link that opens the equipment where it lives: the item on **Supplies** (also for a power station or generator listed there), otherwise **Power & batteries** or **Household**. The equipment's name on a manual or receipt page links there too.
- **PDFs from the chat become manuals.** A PDF you attach in the assistant chat is now kept, so the assistant can save it as a manual or as a receipt / warranty when you ask, linked to the right equipment. Or tap the book icon on the attachment to add it to your manuals yourself. Scanned PDFs without text can now be attached too: the assistant can't read them, but it can keep them.
- **Fix:** editing a manual, receipt or warranty that isn't linked to equipment yet no longer leaves a blank screen.
- **Photos of supplies.** Add a picture to any item on **Supplies**: open it and tap **Take or choose a picture**. It shows next to the item in the list. Photos are shrunk, have their location data removed, are visible without a password, and are included in the backup.

## 1.36.0

- **Receipts and warranties.** The **Manuals** page is now **Manuals & warranties** and keeps the receipts, warranty cards, extended-warranty confirmations and registrations of your equipment next to its manuals. Add one with **Add receipt or warranty**: a photo, a PDF, a saved email (`.eml`) or a text file. Each piece of equipment has its own section with its manuals, receipts and warranties, and a manual's page lists them too.
- **The assistant fills in the details.** **Read and fill in** on a receipt or warranty has the assistant read it (photos included) and note the purchase date, store, price, order and serial numbers, who honours the warranty, the last day of cover, what it covers and how to make a claim. Send it a photo of a receipt in the chat and it can keep it for you; paste a confirmation email and it saves the text.
- **Warranty reminders.** The dashboard reminds you a month before the warranty of a piece of equipment ends (an extended warranty counts over the maker's), and the assistant checks the warranty first when you tell it something broke.

## 1.35.0

- **Manuals.** A new **Manuals** page (menu → Stock) keeps the PDF user manuals of your equipment (generator, power station, radios, water filter, vehicles…) in Ready, readable offline. Open one to read it page by page on any device, jump to a section from its **Contents** (the PDF's bookmarks, or a table of contents the assistant writes), and search inside it or across all manuals; each result opens the right page.
- **The assistant reads your manuals.** Ask it how often to change the oil or what an error code means: it searches your manuals, reads the matching pages and answers with links that open the manual at that page. **Read and summarize** on a new manual has it fill in the brand and model, link it to the equipment in your plan and write a summary (specs, maintenance schedule, safety warnings, troubleshooting).
- **Find manuals online.** **Find manuals** asks the assistant to look up and save the manuals for the equipment in your plan that has none yet, preferring the manufacturer's site. It asks you which model you have when it is not sure, and gives you the link when a site needs you to download the file yourself. Needs internet access to be on in **Settings → Assistant**.
- **QR codes.** **Scan QR code** on the Manuals page (or a photo with a QR code sent to the assistant) reads the code on your device's label and has the assistant follow it to the manual. The code is read on your phone or computer.

## 1.34.0

- **Choose the assistant's search engine.** Web searches often failed because DuckDuckGo blocks automated searches, sometimes for days. Under **Settings → Assistant → Web search** you can now pick **Brave Search** (paste a Brave Search API key), **Google** (paste your Google API key and Programmable Search Engine ID) or **SearXNG** (the address of your own SearXNG server, which may be on your home network). DuckDuckGo stays the default and needs no setup. **Test search** checks that the engine you picked works.
- **Clearer search errors.** When the search engine refuses, the assistant now says why (blocked, wrong key, quota used up) and points you to the setting, instead of asking you to try again in a minute.

## 1.33.0

- **Add one shortfall at a time.** Each item under **Shortfalls** on the **Dashboard** and **Current shortfalls** on **Shopping** now has its own **+** button that puts just that item on the shopping list (you can undo it from the message that appears). Items already on the list show a check mark instead. **Add all to shopping** still adds everything at once.

## 1.32.0

- **Photos of household members.** On **Household**, tap a member to open their details, then **Add a photo**. Choose where it is kept: **In the encrypted vault** (hidden until someone enters the vault password) or **Visible without a password**. You can also pick a picture already in the vault, and later **Move to vault**, **Make visible** or remove it. The small icons on the member cards stay as they are; the pencil on a card still opens the edit window directly. Photos are resized and their location data is removed when you add them.

## 1.31.0

- **Shortfalls open where you fix them.** Tap any item under **Shortfalls** on the **Dashboard** or **Current shortfalls** on **Shopping** to go straight to it: a supply or medication opens its edit window, water and food open **Supplies** filtered to that kind, batteries and generator fuel open **Power & batteries**, and the cash goal opens **Cash**.
- **Edit windows fit on phones.** Edit and add windows no longer run off the right side of a phone screen, so **Save** is always visible. On a phone, **Delete** and **Suggest** show only their icons to make room.
- **Templates on phones.** In **Customize → Templates**, each item row in a list template puts the name on its own line and the quantity, unit, group, priority and remove button underneath, so all of them are visible.

## 1.30.0

- **Medications count down by themselves.** On **Household**, each medication now remembers the day you counted it (**Counted on**, set to today whenever you enter a new quantity) and subtracts what is taken per day since then. The amount on hand, days of supply, shortfalls and the "refill soon" alert all use what is left today. **Taken per day** accepts fractions: 0.5 for one every other day, 0.25 for one every four days. Medications added before this update keep their quantity fixed until you set a **Counted on** date or enter a new count.

## 1.29.0

- **Offline copy as Markdown or plain text.** On **Print binder**, pick the file type next to **Offline copy for phones**: **HTML** (the default, which opens in any browser and includes the Field tools calculators), **Markdown** for notes apps such as Obsidian or Joplin, or **plain text** for any phone, e-reader or text editor. All three hold the whole plan, with check boxes as [ ] / [x]. Ready remembers your choice on each device.

## 1.28.0

- **Export your contacts.** On **Comms & radio**, the Contacts card has a new **Export** button. Pick a format: **vCard (.vcf)** to import into an iPhone, Android phone, Outlook, Mac Contacts or Thunderbird; a **Google / Outlook CSV**; a **CSV** with every field; a **plain-text** list to print or paste; **Markdown**; or **JSON**. Tick "Only ICE contacts" to export just your emergency contacts.

## 1.27.1

- **Print / save PDF works in the Home Assistant Android app.** The app can't open the print dialog, so there the button on **Print binder** (now called **Save PDF**) and the print buttons on lists, scenarios and **Documents** save a PDF to your Downloads instead. Open it there to print or share it.

## 1.27.0

- **See an item's details without editing it.** On a list or kit (and on Shopping), click an item to open its details: quantity, category, priority and the full note, which the row cuts short. **Edit** in that window switches to the form. The checkbox still ticks the item, and double-clicking the name still renames it in place.

## 1.26.1

- **Sidebar panel for everyone.** Ready's Home Assistant sidebar entry is no longer admin-only, so non-admin Home Assistant users can open it too.

## 1.26.0

- **Stored water per scenario.** Edit a scenario and set **Stored water for (days)** when you won't keep water for the whole duration and plan to switch to a sustainable source (well, rain catchment, filter) after that. The scenario's "Water for this" card and its readiness score then measure your stored water against those days instead of the full duration; food still uses the full duration. Leave it empty to keep the old behavior. New "Long-term grid down" scenarios start with 14 days of stored water; existing ones are unchanged until you set it. Scenario templates on the Customize page have the same field.

## 1.25.0

- **Several assistant conversations at once.** Switch between conversations from the history button in the assistant while others keep working; a dot on the button shows when another one is busy. Closing the panel no longer interrupts a reply.
- **Queue messages while the assistant works.** Keep typing and press Enter: your messages wait under the reply, and when it finishes they all go out together as one message. Remove a queued message with its ×.
- **Suggestion buttons start a new conversation.** Buttons like "What should I do next?", "Find gaps" and "Suggest for me" now open a fresh conversation instead of adding to the one you had open. The "Ask Ready" button and the Assistant menu entry still reopen your current conversation.

## 1.24.0

- **Field tools in the offline copy.** The offline copy for phones (Print binder → "Offline copy for phones") now has a **Field tools** section with the calculators: water treatment, unit converter, power and wire sizing, rationing, antenna builder, coordinates and bearings (with your GPS position), sun and moon, heat index and wind chill, rainwater and bug-out range. They use your plan's home location, meeting points, vehicles and supplies as of when the copy was saved, and work with no internet or server. The reference cards were already in the copy under Quick reference. Save a new offline copy to get the tools.

## 1.23.2

- **Offline copy saves in the Home Assistant phone app.** On the Print binder page, "Offline copy for phones" now downloads the file to your phone's Downloads folder from the Home Assistant Android app too. Before, it said the file was saved but nothing arrived.

## 1.23.1

- **Simpler wallet cards.** The "If we get separated" side of the wallet cards now lists each meeting point by name and address only, without the MGRS grid reference. The binder's map places page still has the grid references for radio use.

## 1.23.0

- **Contacts on every wallet card.** A new **Wallet cards** section on **Household** sets contacts that go on everyone's card, such as both parents. They are printed first, followed by the contacts picked for each person.
- **Up to five contacts per card.** Wallet cards now list up to five people under "If found or hurt, call", instead of three.

## 1.22.0

- **Choose who is on each wallet card.** Edit a person on **Household** and use **Wallet card contacts** to pick up to three contacts for the "If found or hurt, call" part of their wallet card, in the order you tap them. A child's card can list the parents and a school friend's family, an adult's card a partner and a sibling. Leave it empty to keep the automatic choice (ICE contacts first, then A to Z).

## 1.21.0

- **Pick your family's radio channels.** On **Comms & radio**, the radio channel plan now has **Primary channel** and **Backup channel** pickers. The wallet cards print the primary channel (and the backup, if you pick one) instead of guessing from the list, and the binder's radio plan marks both. Leave the primary on **Automatic** to keep the old choice.
- **Print only the part you need.** On **Print binder**, new **All** and **None** buttons sit next to the section picker. Tap **None**, then the one section you want (wallet cards, the crisis log sheet…) to see and print just that, without scrolling through the whole binder.
- **Wallet cards use your emergency number.** The wallet cards in the Binder now show the emergency number set on the Binder page instead of always printing "911 / 112".

## 1.20.2

- **No more doubled first message.** In a new conversation, the first message you send to the assistant no longer shows twice while it is answering.

## 1.20.1

- **One Power tips card.** The separate **Power tips** and **Power station tips** cards on **Power** are merged into one **Power tips** card at the bottom of the page.

## 1.20.0

- **Recharge power stations from the generator.** Edit a power station and turn on **Recharge from the generator**. Whatever solar and its stored charge can't cover over your target days is then counted as generator fuel, using your fuel per kWh. The **Generator fuel** card on **Power** shows fuel for appliances and fuel for recharging stations separately, and the shopping list uses the total. Your readiness score also counts the extra days your stored fuel buys.
- **See where your stored power comes from.** The **Stored power** card now splits the energy for your target days into solar, stored charge, recharging from the generator (with the fuel it takes) and anything not covered. It also shows how much fuel your panels save.
- **What if I add more panels?** Type extra panel watts on the **Stored power** card to see the effect on days, solar and generator fuel. It's only a simulation, so nothing is saved.
- **Describe your generator.** On **Power**, the **Generator & fuel** card now has **Add generator**. Pick your model (Firman WH3300iE, Honda, Champion, Westinghouse, Predator) to fill in its specs, or pick **Other** and let the assistant fill them in. Set whether it's an inverter, which fuels it takes (gasoline, dual-fuel, tri-fuel, propane, diesel) and which one you'll run it on. Running and starting watts for gasoline and propane are separate.
- **A running and charging plan.** Ready checks your generator appliances against what the generator can run on the fuel you chose, keeping long runs under 80%. It tells you whether you can charge the stations at the same time, which station to charge first, and about how many hours a day recharging takes. It also gives tips for dual-fuel and for inverter or conventional generators. Add each station's **AC charging (W)** to get a more precise plan.
- **One Generator & fuel card.** The separate **Run from the generator** card under power stations is merged into **Generator & fuel** on **Power**, so the generator, its appliances, the fuel per kWh and the fuel totals are all in one place.
- **Link power stations and generators to Supplies.** If your power station or generator is also listed in **Supplies**, choose it under **Same item in Supplies** when you edit it. Supplies then shows **⚡ On Power** next to the item, and Power links back to it.
- **Stored fuel links to Supplies.** Tap **Stored fuel** on the **Generator fuel** card to open **Supplies** filtered to your fuel, where you can edit it.

## 1.19.2

- **Documents tiles filter the checklist.** Tap **Printed**, **In go-bag**, **Digital backup** or **In safe** at the top of the **Documents** page to see only the documents still missing that step. Tap it again to show everything.
- **Vault tiles filter too.** On the **Document vault** page, tap **Documents backed up** to list the checklist documents that have no file in the vault yet, each with an **Add scan** button. Tap **From Google Drive** to show only the files synced from Drive.
- The active tile on **Supplies**, **Documents** and **Document vault** is now outlined, so you can see which filter is on.
- **Dashboard water and food links keep working after you rename categories.** The **Water** and **Food** tiles on the dashboard now open **Supplies** filtered to everything that counts as water or food, even if you renamed or added those categories.
- **No more gaps between cards.** Cards in two- and three-column layouts now sit right under the card above them instead of lining up in rows, so a short card next to a tall one no longer leaves an empty space. You'll see it on **Customize**, **Comms**, **Skills**, **Household**, **Scenarios**, **Lists** and **Field tools**.

## 1.19.1

- **Summary tiles on Supplies filter the list.** **Below target**, **Water** and **Food** are now clickable like **Expiring**: tap one to show only those items, tap again to clear.

## 1.19.0

- **Fill in the binder's blank lines.** The emergency number, poison control, utility outage line and the water, gas and electrical shut-off locations used to print as blanks. Fill them in under **Phone numbers and shut-offs** on the **Print binder** page, or in **Settings → Print binder**. Leave one empty to keep a blank line to write on.
- **Edit links on every binder section.** Each section of the binder now has an **Edit** link to the page its content comes from, such as Household, Comms or a scenario. The links don't print and aren't in the offline copy.

## 1.18.6

- **More room for check-in notes.** On the **Comms** page, each check-in's notes now wrap over several lines and grow as you type, so long instructions are readable without scrolling sideways.
- **Radio channel plan moved to the bottom of the Comms page.** The channel list can get long, so the check-in schedule, cheat sheet and comms notes now come before it.

## 1.18.5

- **Fixed check-in times set by the assistant showing up blank.** On the **Comms** page, the **Check-in schedule** now reads times like "08:00" and fills in the hour and minute, including schedules the assistant already saved.
- **Notes on each check-in time.** Each time now has a notes line (what to report, who listens), and the channel field is wider so long fallback chains fit. Notes also print in the binder.

## 1.18.4

- **Fixed the assistant sending a button's question twice.** Clicking a button such as **Review plan** (and the other **Ask the assistant** buttons across the app) now sends its message once.

## 1.18.3

- **Map place is a dropdown again**, with everything on the map in it: in a meeting point on **Comms & radio**, open **Map place** to pick one of your waypoints, add a new waypoint at the meeting point's coordinates, or find its address.
  - It also lists the other places on the map that aren't waypoints: meeting points with their own coordinates, and home. Picking one adds a waypoint there. If it was another meeting point, both are linked to that waypoint, so they stay together.
  - The **×** next to it unlinks the waypoint.
- **Choosing a map**: on **Offline maps**, clicking anywhere on a map in the **Maps** list, including its name, now shows that map. Double-click the name to rename it.

## 1.18.2

- **Linking a waypoint to a meeting point works again**: in a meeting point on **Comms & radio**, **Link existing waypoint** now opens a list of your waypoints right in the form. Tap one to link it, then **Save**. Before, choosing from the dropdown could close the form without saving in some browsers and in the Home Assistant app.
- Forms no longer close when a click only ends on the dark area around them, for example after selecting text.

## 1.18.1

- **Meeting point map place is easier to set**: in a meeting point (**Comms & radio**), **Map place** now shows what it is linked to and has three clear choices: **New waypoint** (at the meeting point's coordinates), **Find address**, or **Link an existing waypoint**. **Unlink** removes the link.
- **Deleting a waypoint** on **Offline maps** now closes its details card, so it no longer looks like it is still there. A waypoint linked to a meeting point can be edited or deleted from the **Waypoint** button next to that meeting point in **Places**.
- **Home on the map**: the 🏠 Home place is your home location, not a waypoint. Select it to **Remove home**, or select a waypoint or meeting point and choose **Use as home**, so home and that place show as one. Moving that place moves home with it.

## 1.18.0

- **Meeting points on the map**: on **Comms & radio**, a meeting point can now be linked to a waypoint on **Offline maps**. In the meeting point, **Map place** picks an existing waypoint, or **Find address** looks the address up and adds a waypoint there. Linked, they share one spot: moving either one moves both, and the map shows them as one place.
  - Adding a meeting point with an address (and no coordinates) puts it on the map by itself when you save.
  - The **Map** button now always opens the Offline maps page with the meeting point selected, instead of the OpenStreetMap website. For a meeting point with only an address, it finds the address first.
  - On the map, a selected waypoint has **Make meeting point**, and a linked meeting point has **Edit waypoint**.
  - Looking up an address sends it to OpenStreetMap's address search, so it needs internet. Without it, pick the place on the map instead.

## 1.17.0

- **Choose how hard the assistant thinks**: under **Settings → Assistant**, turning on **Thinking mode** now shows a **Reasoning effort** choice: Low (fastest, cheapest), High (DeepSeek's default) or Max (most thorough, slowest, uses the most credits).

## 1.16.0

- **Lock places on the map**: on **Offline maps**, the lock button under the fullscreen button stops home, meeting points and waypoints from being dragged, so you can't move one by mistake. Tapping a place still shows its details. Click it again to unlock.
  - The choice is remembered on each device.

## 1.15.0

- **Your own reference cards**: on **Field tools → Reference**, **Add card** makes a card of your own (the gas shutoff, the well pump reset, a neighbor's generator…), shown above the built-in ones. Tap the pencil on a card to change or delete it.
  - Cards use simple formatting: **bold**, lines starting with "- " for bullets and "1. " for numbered steps.
  - They print with the binder's Quick reference section and are in the offline copy.
  - The assistant can write them for you too: ask it to "add a reference card for…".

## 1.14.0

- **Models come from your DeepSeek account**: the Model and Photo model lists under **Settings → Assistant** now show the models DeepSeek offers your sign-in or API key, so new models appear without waiting for an update.
  - The note under Model says how many were found, or why the list could not be loaded. A refresh button next to it asks DeepSeek again.
  - If DeepSeek cannot be reached, the last list it sent is kept, also after a restart.
  - A model you picked earlier stays selected even if DeepSeek stops listing it, marked "not listed by DeepSeek".

## 1.13.5

- **Fits better on phones**: nothing on a phone screen should run off the side or get squeezed any more.
  - Scenario steps and the dropdown values under Customize put their buttons on a second line, so the text keeps its full width.
  - Card titles with several buttons (such as Radio channel plan under Comms) wrap neatly instead of overlapping, and the Radio cheat sheet title is no longer hidden by its tabs.
  - The Batteries needed table on Power & batteries scrolls inside its card instead of pushing the whole page sideways.
  - The Print binder's tables fit the screen, and the wallet cards show the back under the front. Printing is unchanged.

## 1.13.4

- **Vehicles on the Household page**: set your car's fuel type, tank size and consumption (L/100 km) in the new Vehicles card under Household. They used to be only under Field tools → Bug-out range, which is where you see how far each vehicle gets you.
- **Scrolling no longer gets stuck**: the page could stop scrolling after closing a dialog that had opened on top of another one (for example a confirmation over a form). Scrolling now comes back when the last dialog closes.

## 1.13.3

- **Resize the map's width too** (Offline maps): drag the handle on the map's right edge to make it wider or narrower, or the corner handle to change both width and height. The list of maps and places beside it takes the rest of the space. Double-click a handle to reset it. Ready remembers the size on each device.

## 1.13.2

- **Zoomed-out offline maps keep showing the map**: zoom out past a raster map's first zoom level and the map now shrinks with the view instead of turning into an orange box. You can zoom out down to a view of the whole world. Very large raster maps shrink only a few levels, and vector maps not at all; past that, the orange box still shows where the map is.

## 1.13.1

- **Zoom out as far as you like on offline maps** again. Below a map file's lowest zoom level, where it has no tiles, the area it covers shows as an orange box. Use *zoom in to see it* to jump back to the map.
- **Add places by clicking the map**: click or right-click a spot on a tile map (long-press on a touch screen) and a menu there adds a waypoint or meeting point, or sets home. This works in fullscreen too.
- **Move places by dragging**: drag a waypoint, meeting point or home on the map to move it. It is saved when you let go, and you can undo it from the message that appears.

## 1.13.0

- **Safe** (Documents): a new check for documents and items you keep in a physical safe, such as spare keys or original deeds. It is off for each document until you click its **Safe** chip, so it never lowers your score on its own. The **In safe** total appears once one document uses it.
- **Skip checks a document does not need**: open a document and use **Checks that apply** to turn off Printed, Go-bag, Digital or Safe for it (a key is never printed or scanned). Checks you turn off show as faded chips, are left out of the totals and the readiness score, and print as *n/a* in the binder. Click a faded chip to track it again.
- The Documents score on the dashboard now shows how many documents are complete instead of how many are printed.

## 1.12.0

- **Fullscreen maps** (Offline maps): the button in the map's top-left corner fills the screen with the map; press it again or Esc to go back. Drag the handle under the map to make it taller or shorter (double-click the handle to reset). Ready remembers the height on each device.
- **Large map files upload reliably**: maps are now sent in small pieces, so big MBTiles and PMTiles files no longer fail partway with *413 Content Too Large* behind Home Assistant or a reverse proxy. If the connection drops for a moment, the upload carries on where it stopped.
- **Online map fixed**: OpenStreetMap had started showing *Access blocked* tiles because Ready sent no referrer with tile requests. Requests to OpenStreetMap's tile servers now include Ready's address (only its origin, and only for those requests).
- **Maps no longer go blank when you zoom**: you can't zoom out past the lowest zoom level in the map file, and if a file's details list more zoom levels than it holds tiles for, Ready uses the levels it actually holds. Zooming in past the most detailed level enlarges the last tiles.

## 1.11.0

- **Field tools** (menu → Tools): calculators that work without internet. Water treatment (bleach drops and boil time), unit converter, power and wire sizing (runtime, inverter, voltage drop, solar), rationing what-if, rainwater collection, heat index and wind chill, sunrise, sunset and moon phase, coordinates (latitude/longitude, UTM and MGRS, distance and bearing, true and magnetic bearings) and a bug-out **range check** for your vehicles. The assistant uses the same calculators.
- **Antenna builder** (Field tools → Antenna): enter a frequency or pick a band (GMRS, 2 m, 70 cm, MURS, NOAA, CB, HF) and get the cut lengths for a dipole, quarter-wave ground plane, J-pole or end-fed half-wave, in metric or feet and inches, with a diagram, a parts list, step-by-step build and tuning directions, and safety notes.
- **Offline maps** (menu → Plan → Offline maps): add **MBTiles** or **PMTiles** files, or a **map PDF**. Georeferenced PDFs (ISO GeoPDF, as USGS and USFS publish them) show your GPS position on the page. Add waypoints (water, caches, shelter, hazards), see meeting points and home on the map, and pick coordinates by clicking. Areas you have viewed keep working when the server can't be reached. *Where to get maps* on the page lists free sources.
- **Comms & radio**: a **radio channel plan** with standard FRS/GMRS, MURS, NOAA weather, CB, marine and ham calling channels, **CHIRP** CSV import and export to program your radios, a **check-in schedule** (hourly or daily windows) with the next check-in shown, and a radio cheat sheet: phonetic alphabet, Morse code (play it as sound or flash the screen), prowords and how to make a call. Meeting points now take latitude and longitude.
- **Crisis clock**: when a scenario is in crisis mode, the dashboard shows how long it has been going, the next radio check-in, days of water and food on hand, and today's sunset.
- **Reference cards** (Field tools → Reference): water, food safety, carbon monoxide, bleeding, CPR, cold and heat illness, sanitation, shutting off utilities, signaling, knots and navigation. They print in the binder, which now also has your radio plan and a list of map places with MGRS grid references.
- **Home Assistant sensors** (Settings → Home Assistant sensors): link a power-station battery sensor to keep its charge up to date, get alerts when a freezer, fridge or tank reading is out of range, and let a grid-power sensor turn on crisis mode after an outage of a few minutes. Inside Home Assistant it connects by itself; a standalone install uses a long-lived access token.
- **Home location** (Settings): set it or use your phone's location for sun times, distances and bearings, and your magnetic declination for compass bearings.
- **Offline copy for phones** (Print binder → *Offline copy for phones*): saves the whole plan as one file that opens in any browser with no server and no internet. Keep it on every phone in case the Ready server is down too.
- **Crisis log**: during crisis mode, log what happens from the dashboard or the scenario page: notes, decisions, radio traffic, supplies used, damage. One tap logs that a family member checked in, and each button shows how long ago they last did. The assistant can log entries for you, and the binder has a printed log sheet.
- **Wallet cards** (Print binder): a credit-card-size card for each person, to cut out and fold. One side has their medical details and who to call; the other has the meeting points with grid references, the family radio channel and check-in times.
- **Official weather alerts** (Settings → Home location): turn on alerts from the US National Weather Service or Environment Canada for your home. Active warnings show on the dashboard, and the full text is in Field tools → Weather & alerts. Only your home location, rounded to about 1 km, is sent.
- **Barometer** (Settings → Home Assistant sensors → *Air pressure*): link a pressure sensor and Ready warns when the pressure falls fast (4 hPa in 3 hours by default), a sign of a storm coming even when the internet is down.
- Home Assistant alerts on the dashboard now open the sensor settings.

## 1.10.0

- **Make the app your own** with the new **Customize** page (in the menu under Tools, and linked from Settings and the Supplies page). Every change can be undone.
- **Your own dropdown values.** Add, rename, reorder or remove supply categories, battery types, document categories, scenario categories, contact roles and meeting point kinds. Renaming moves every record that used the old name; removing a value in use asks where to move those records. Supply and document categories can have their own emoji.
- **Supply categories choose what they count toward.** A category can add to your water, food, fuel or battery totals, so a new "Freeze-dried" category can count toward food days just like "Food" does. The add form shows the calories, liters or battery-type fields to match.
- **Defaults for new records.** Pick what new supplies, devices, tasks and the rest start with, for example storage location "Pantry" or unit "cans". The add forms open already filled in.
- **Edit the kit and scenario templates.** Change the items of the built-in go-bag, car kit and other templates, or the steps of a scenario plan; hide the ones you don't need; reset a changed one to the original; or make your own. **Save as template** on a list or scenario turns it into a template for next time. Lists and scenarios you already made are not changed.
- **Suggest with AI** in every add and edit form fills the empty fields from what you typed (for example calories per unit and a sensible target for "Canned chili"). Suggested fields are marked so you can check them before saving. It never guesses dates, prices or how much you own.
- The assistant can make all of these changes too: ask it to add a category, set your usual storage location, or improve a kit template.

## 1.9.0

- **Medications are a list with how much you have** (Household page). Each member card now lists their medications. **Add** one with its dose, the quantity on hand (tablets, mL, pens…), how many are taken per day and an optional expiry date. Ready shows how many **days of supply** each one gives, in green when it covers your self-sufficiency goal, yellow when it falls short and red under a week.
- Medications that fall short of your goal show up in **Shopping / shortfalls**, and the dashboard warns about medications with under a week left, or that have expired or expire within 30 days. The **print binder** lists each person's medications with the amount on hand.
- The old free-text *Medications* note on a member is kept and still shown, so nothing is lost. Add each medication to the list, then clear the note. The assistant adds medications to the list too.

## 1.8.0

- **Choose the appliance and what runs it** (Power & batteries page, *What you'd run from it*). **Add** now opens a picker of common appliances (fridge, router, CPAP, microwave, well pump, space heater and more) with typical watts and hours filled in. Choose whether each one runs from a **power station / battery** or from the **generator**.
- Appliances on the generator no longer count against your stored battery power. Instead they size your **generator fuel**, from their energy use and a new *Fuel per kWh* setting (about 0.5 L/kWh by default). Without any generator appliances, fuel is still worked out from burn rate and run time as before.

## 1.7.0

- **Age comes from the date of birth.** Household members now have a **Date of birth** instead of a typed-in age. Their age, and for people their life stage (infant, child, teen, adult, senior), is worked out from it and stays correct as time passes. An estimated date is fine for a rescue pet. Members you already added keep their age until you enter a birth date.
- **Calories come from weight.** Enter a member's weight (kg) and Ready calculates their daily calories instead of using one number per kind. People use the Schofield equations (WHO/FAO) from weight, age and sex, times an activity level; babies under a year use the IOM infant formula. Dogs and cats use the standard veterinary formula (70 × kg^0.75) with puppy, kitten and activity adjustments. Other pets get a rough mammal estimate; set the calories by hand for birds, reptiles and the like. Without a weight nothing changes, and a calories value you set yourself still wins.
- Each member card says whether the calories are calculated, set by hand or a default, and shows the weight and age.

## 1.6.0

- **Power stations and home batteries** (Power & batteries page): add big batteries like EcoFlow DELTA or RIVER units, Jackery, Bluetti or Anker SOLIX. Pick a model to fill in its capacity and output, or enter your own, then list the appliances you would run (**Add common appliances** gives a fridge, router, CPAP and more). Ready shows how many days your stored power lasts for essentials and for everything, how much solar panels add back each day (set your peak sun hours there or on the Settings page), and warns when an appliance or everything at once is more than a station can deliver.
- Power stations count in the power readiness score, and the dashboard reminds you when a station is below half charge or due for a top-up.
- The document vault now takes files up to 4 GB (was 50 MB), both uploads and Google Drive sync. Files are encrypted and stored in pieces, so even very large ones never have to fit in memory, and a damaged or incomplete file is detected when you open it.
- Uploads show a progress bar on the Vault and Documents pages. Keep the page open until it finishes; an interrupted upload leaves nothing behind.
- Downloads go straight to disk instead of being prepared in the browser first, so big files start right away.
- Ready refuses an upload when the server's disk does not have room for it.
- Fixed: uploading a `.json` file to the vault failed.
- Files already in the vault stay readable as they are.

## 1.5.0

- A file in the document vault can now back up several checklist documents, for example one ready-to-print Google Doc that holds your contact list, medication list and medical records. Click the link button on a file (it shows **Link to documents** or the documents it covers) and tick every document it contains; each **All** button ticks a whole category. Every ticked document counts as backed up digitally.
- Files you already linked keep their link when you update.

## 1.4.0

- Google Drive sync now handles several folders. Under **Document vault → Google Drive sync**, share another folder with the same service account and paste its link in **Add a folder**. Each folder shows how many files it has, when it last synced and any problem reading it; one folder failing no longer stops the others.
- Stop syncing a single folder with its delete button: the files already copied stay in the vault, marked "No longer in Drive".
- Files from Drive now show which folder they came from, and folders renamed in Drive are picked up on the next sync.
- A folder that is no longer shared with the service account is reported as an error instead of looking empty.
- Your existing folder carries over when you update.

## 1.3.0

- New **Document vault** (sidebar → Document vault): keep encrypted copies of passports, insurance policies, prescriptions and other important papers in Ready. Choose a vault password; it is needed to open, download or delete files, and the vault locks itself after 10 idle minutes. A lost vault password cannot be recovered.
- A file in the vault linked to a document on the **Documents** checklist counts as that document's digital backup, in the checklist, the print binder and the readiness score. Use the new upload button on any document to add a scan straight from the checklist.
- **Google Drive sync**: connect a Drive folder (with a Google Cloud service account) and Ready copies everything in it into the vault on a schedule, for an offline backup. Google Docs are saved as PDF, Sheets as Excel. Files deleted from Drive are kept. Syncing does not need the vault password.
- The assistant knows which documents have a copy in the vault, but cannot open the vault.

## 1.2.0

- Give the assistant documents: use the paperclip in the assistant (or drag and drop / paste) to attach PDFs, Word files and text files such as an insurance policy, a manual or a contact sheet. It reads them and puts what is useful into your plan. Text is extracted on your device; scanned PDFs need to be sent as photos.
- Settings now has everything plan-wide in one place: the self-sufficiency goal (days), cash goal, monthly spending, currency (previously only set in the setup wizard), household profile, generator and PACE communication plan. The goal on the dashboard links straight to it.
- The assistant can now search the web and read public pages. It cannot reach your local network (home devices, Home Assistant itself, routers): addresses are checked as they are connected to, including after redirects. Turn it off under Settings → Assistant → Internet access.

## 1.1.0

- Take photos of what you have and the assistant identifies it: use the camera button in the assistant or **Scan photo** on Supplies. It counts items, reads expiry dates it can see, updates your inventory (adding to existing items instead of duplicating) and suggests what is missing or needs attention. Every change can be undone.
- Photos are resized on your device before upload (which also removes location data) and kept in the local database with the chat.
- New **Photo model** setting under Settings → Assistant; on Automatic it uses a DeepSeek model that can read images.

## 1.0.1

- DeepSeek sign-in can now be started from Home Assistant and other devices; the button was disabled away from localhost. Paste the 127.0.0.1 address DeepSeek sends you to, or just its `?code=…&state=…` part.
- Sign-in requests send the same client headers as DeepSeek Harness.

## 1.0.0

- First Home Assistant release: opens in the sidebar (ingress), database stored in the app's config folder and included in backups.
- DeepSeek sign-in works from any device: paste the callback address when the app isn't opened on the server itself.
