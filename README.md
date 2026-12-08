# @nekosuneprojects/helldivers2-api

Helldivers 2 for Node.js: game information, live world/event data from [NekoSune Game Tracker](https://gametracker.nekosunevr.co.uk), with an on-disk JSON cache so it keeps working offline. **No API key is needed.**

```bash
npm install @nekosuneprojects/helldivers2-api
```

```js
const Helldivers2 = require('@nekosuneprojects/helldivers2-api');
const helldivers2Tracker = Helldivers2();

const about = await helldivers2Tracker.About();               // games/helldivers2/meta.json
```

## Live world data

Keyless, from `/api/game-tracker?game=helldivers-2`, cached for 60 seconds and kept on disk for offline reads.

```js
const world = await helldivers2Tracker.world();                 // { gameName, badges, highlights, details, sections, fetchedAt }
console.log(world.highlights);

```

## Realtime updates

`watch()` polls the website (default every 5 minutes, minimum 30 s) and emits events when something changes. The timer never keeps your process alive by itself.

```js
const watcher = helldivers2Tracker.watch({ intervalMs: 5 * 60 * 1000 });
watcher.on('world', ({ game, profile }) => console.log(game, profile.highlights));
watcher.on('error', err => console.warn(err.message));
// watcher.stop();
```

## Options

| Option | Default | Meaning |
| --- | --- | --- |
| `cacheDir` | `~/.cache/nekosune-game-tracker/helldivers2` | Writable folder for cached JSON |
| `live` | `true` | `false` never contacts the website (or set `NEKOSUNE_GAMETRACKER_LIVE=0`) |
| `liveMaxAgeMs` | `600000` | Age after which a read refreshes cached live codes |
| `gameTrackerApiKey` | none | Optional `nst_` key; only used if the public feed is unavailable |
| `githubToken` | none | Optional token for JsonData GitHub sync rate limits |

`data.sync()` downloads new or changed JSON from the JsonData branch (`games/helldivers2`). `search(query)` and `record(category, id)` read bundled and cached JSON.

## Updating the bundled JSON

`npm run update-data` refreshes `data/codes/*.json` from the website before a release. Installed copies refresh their own cache at runtime, so this only matters for the offline copy inside the tarball.

MIT © NekoSuneVR · https://github.com/NekoSuneProjectsNPM/game-tracker
