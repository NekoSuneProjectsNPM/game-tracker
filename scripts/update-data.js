#!/usr/bin/env node
'use strict';
/*
 * Refresh this package's bundled JSON from NekoSune Game Tracker before a release:
 *   data/codes/<game>.json for every live.codeGames slug (website merged over what is bundled now)
 *
 *   node scripts/update-data.js            keyless public feed
 *   GAMETRACKER_API_KEY=nst_... node ...   also tries /api/v1/codes when the public feed is unavailable
 *
 * Installed packages do not need this: they refresh their own cache at runtime. This only keeps the
 * offline copy inside the npm tarball recent. It never touches package.json or the version.
 */
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
// Packages built from TEMPLATE use src/data-source.js; older game packages have src/live-config.js.
const fsSync = require('node:fs');
const dataSource = require(fsSync.existsSync(path.join(__dirname, '..', 'src', 'live-config.js')) ? '../src/live-config' : '../src/data-source');
const { createLiveFeed, mergeCodeDocs } = require('../src/gametracker-live');

const codesFrom = source => (source.live && source.live.codeGames) || source.codeGames || [];

async function main() {
  const games = codesFrom(dataSource);
  if (!games.length) { console.log('No live.codeGames configured in src/data-source.js; nothing to update.'); return; }
  const cacheDir = await fs.mkdtemp(path.join(os.tmpdir(), 'gt-update-'));
  const feed = createLiveFeed({ gameId: dataSource.gameId, codeGames: games, cacheDir, apiKey: process.env.GAMETRACKER_API_KEY || undefined, live: true });
  let failed = 0;
  try {
    for (const game of games) {
      const file = path.join(__dirname, '..', 'data', 'codes', game + '.json');
      let bundled = null;
      try { bundled = JSON.parse(await fs.readFile(file, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
      try {
        const entry = await feed.fetchCodes(game);
        const merged = mergeCodeDocs(bundled, entry.data);
        await fs.mkdir(path.dirname(file), { recursive: true });
        await fs.writeFile(file, JSON.stringify(merged, null, 2) + '\n');
        console.log(`${game}: ${merged.Active.length} active, ${merged.Expired.length} expired, ${merged.Unknown.length} unknown`);
      } catch (error) {
        failed++;
        console.error(`${game}: ${error.message}${error.status === 401 ? ' (public feed not deployed yet? set GAMETRACKER_API_KEY)' : ''}`);
      }
    }
  } finally { await fs.rm(cacheDir, { recursive: true, force: true }); }
  if (failed) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
