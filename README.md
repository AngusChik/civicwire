# Civicwire

Civicwire monitors public announcements and reporting about homelessness funding in Canada. The default feed puts Southern Ontario first, including London, Guelph-Wellington, Peel, York Region and Toronto. Each item links to the original notice or its indexed news result.

## GitHub Pages

[Open the public monitor](https://anguschik.github.io/civicwire/). GitHub Actions checks the national sources and five Southern Ontario areas on a half-hourly schedule. It also rotates through other Canadian regions. Published notices carry forward between checks. Choosing a community and radius filters that collection on your device. **Refresh feed** loads the latest published collection. ASAP, daily and weekly alerts arrive on an active check, and their settings and history are local to this browser.

Run `node scripts/build-pages.mjs` to collect the public feed and build the static dashboard in `dist/pages/`. To retain earlier discoveries, pass `--previous-file` with the path to a previously published `data/feed.json`. The repository's Pages workflow does this automatically.

## Run locally

Use Node.js 22 or later and run the following command from this directory. The local server has no package dependencies.

```sh
node server.mjs
```

Open [Civicwire on your computer](http://127.0.0.1:4195/). Use the `PORT` environment variable to change the port. The default server listens on the loopback interface.

## Using the live server

- **Monitor** shows verified existing notices immediately. The app checks the sources in the background while open, about every five minutes. Use **Check now** for an earlier scan. Recent checks are shared to avoid repeated source requests.
- **Coverage area** lets you choose a Canadian community and a radius from 5 to 500 km. The monitor searches for homelessness funding in nearby communities and matches known notices by the places they cover. Distances use community centres. Regional programs are labelled separately. You can include wider provincial or national notices, or return to Canada-wide coverage.
- **Sources** lists the government newsrooms and news searches, their most recent check, and the number of matches found. A source can be reachable and have zero relevant items. Discovery depends on the articles a provider indexes and the public information in its headlines or excerpts.
- **Alerts** lets you choose ASAP, daily or weekly delivery for the selected coverage area. The first live check after changing areas sets a new baseline. Earlier alerts remain in history, and new recaps cover the new area. A recap is due after 24 hours or seven days and appears on an active check when there are new items. Delivery preferences and history belong to the current browser.
- Region filters include regional announcements that may affect the selected city. A Peel or York allocation can cover several municipalities. The linked notice identifies the recipient and any published local share.

The browser can show optional device notifications with permission on supported devices over HTTPS. On iPhone, add the hosted web app to the Home Screen. Closing the app or having the browser suspended pauses checks until it runs again.

## Data and build

The source catalogue and parsers live in `lib/engine.mjs`. The dated starting archive lives in `lib/snapshot.mjs`. The server merges scan results with the earlier feed and keeps up to 700 records. The local server saves the feed in `.sites-runtime/feed-v1.json`. The hosted Worker uses its edge cache, and the browser keeps the last feed it received for offline reading.

Run the backend regression checks with `node --test`. To build the private Sites Worker, install the pinned build dependency with `pnpm install` and run `node scripts/build.mjs`. Static assets are bundled into the Worker so the dashboard and API share the same origin.
