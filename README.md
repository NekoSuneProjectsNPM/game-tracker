# @nekosuneprojects/cookierunkingdom-api

Cookie Run: Kingdom for Node.js: game information, redeem codes from [NekoSune Game Tracker](https://gametracker.nekosunevr.co.uk), with an on-disk JSON cache so it keeps working offline. **No API key is needed.**

```bash
npm install @nekosuneprojects/cookierunkingdom-api
```

```js
const CookieRunKingdom = require('@nekosuneprojects/cookierunkingdom-api');
const cookieRunKingdomTracker = CookieRunKingdom();

const about = await cookieRunKingdomTracker.About();               // games/cookierunkingdom/meta.json
```

## Redeem codes (live)

Codes come from the website's keyless feed `/api/public/codes/cookie-run-kingdom`, merged over the audited JsonData archive and the copy bundled in this package. A read refreshes the cached feed when it is older than 10 minutes; offline, the last cached copy is used.

```js
const active = await cookieRunKingdomTracker.codes.active();         // [{ code, items, expiry, redeemUrl, ... }]
const one = await cookieRunKingdomTracker.codes.get('SOMECODE');
const found = await cookieRunKingdomTracker.codes.search('primogem');
await cookieRunKingdomTracker.codes.active({ live: true });          // force a download now
await cookieRunKingdomTracker.codes.active({ live: false });         // archive only, no network
```

## Realtime updates

`watch()` polls the website (default every 5 minutes, minimum 30 s) and emits events when something changes. The timer never keeps your process alive by itself.

```js
const watcher = cookieRunKingdomTracker.watch({ intervalMs: 5 * 60 * 1000 });
watcher.on('codes', ({ game, added, expired }) => {
  for (const c of added) console.log('New code', game, c.code);
  for (const c of expired) console.log('Expired', game, c.code);
});
watcher.on('error', err => console.warn(err.message));
// watcher.stop();
```

## Options

| Option | Default | Meaning |
| --- | --- | --- |
| `cacheDir` | `~/.cache/nekosune-game-tracker/cookierunkingdom` | Writable folder for cached JSON |
| `live` | `true` | `false` never contacts the website (or set `NEKOSUNE_GAMETRACKER_LIVE=0`) |
| `liveMaxAgeMs` | `600000` | Age after which a read refreshes cached live codes |
| `gameTrackerApiKey` | none | Optional `nst_` key; only used if the public feed is unavailable |
| `githubToken` | none | Optional token for JsonData GitHub sync rate limits |

`data.sync()` downloads new or changed JSON from the JsonData branch (`games/cookierunkingdom`). `search(query)` and `record(category, id)` read bundled and cached JSON.

## Updating the bundled JSON

`npm run update-data` refreshes `data/codes/*.json` from the website before a release. Installed copies refresh their own cache at runtime, so this only matters for the offline copy inside the tarball.

MIT © NekoSuneVR · https://github.com/NekoSuneProjectsNPM/game-tracker
