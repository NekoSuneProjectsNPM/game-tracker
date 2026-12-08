#!/usr/bin/env node
'use strict';
/*
 * Refresh codes/games/*.json (and codes/directory.json) from NekoSune Game Tracker.
 *
 *   node scripts/update-codes-from-website.js                  every game the website lists
 *   node scripts/update-codes-from-website.js genshin-impact   only these games
 *   GAMETRACKER_API_KEY=nst_... node scripts/...               fall back to /api/v1 if the public feed is unavailable
 *
 * Website records are merged over the audited files here: website fields win, "expired" is final,
 * a past expiresAt means expired, and codes that only exist here are kept. Review the diff and commit;
 * installed packages pick the change up on their next data.sync() and from the live feed directly.
 */
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createLiveFeed, mergeCodeDocs, GAME_TRACKER_ORIGIN } = require('./gametracker-live');

const root = path.join(__dirname, '..');
const apiKey = process.env.GAMETRACKER_API_KEY || undefined;

async function getJson(url) {
  const res = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'NekoSune-Game-Tracker-npm', ...(apiKey ? { Authorization: 'Bearer ' + apiKey } : {}) } });
  if (!res.ok || !String(res.headers.get('content-type')).includes('json')) throw new Error(url + ' returned HTTP ' + res.status);
  return res.json();
}

async function main() {
  let directory = null;
  try { directory = await getJson(GAME_TRACKER_ORIGIN + '/api/public/codes'); }
  catch (error) { if (apiKey) directory = await getJson(GAME_TRACKER_ORIGIN + '/api/v1/codes'); else console.warn('Directory: ' + error.message); }
  const listed = directory ? directory.games.filter(Boolean).map(g => g.game) : (await fs.readdir(path.join(root, 'codes', 'games'))).map(f => f.replace(/\.json$/, ''));
  const games = process.argv.slice(2).length ? process.argv.slice(2) : listed;
  const cacheDir = await fs.mkdtemp(path.join(os.tmpdir(), 'jsondata-codes-'));
  const feed = createLiveFeed({ gameId: 'jsondata', codeGames: games, cacheDir, apiKey, live: true, timeoutMs: 30000 });
  let failed = 0;
  try {
    for (const game of games) {
      const file = path.join(root, 'codes', 'games', game + '.json');
      let current = null;
      try { current = JSON.parse(await fs.readFile(file, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
      try {
        const merged = mergeCodeDocs(current, (await feed.fetchCodes(game)).data);
        await fs.writeFile(file, JSON.stringify(merged, null, 2) + '\n');
        console.log(`${game}: ${merged.Active.length} active, ${merged.Expired.length} expired, ${merged.Unknown.length} unknown`);
      } catch (error) { failed++; console.error(`${game}: ${error.message}`); }
    }
    if (directory) {
      const out = { ...directory, success: true, requiresApiKey: false, endpoint: '/api/public/codes/{game}', source: GAME_TRACKER_ORIGIN };
      await fs.writeFile(path.join(root, 'codes', 'directory.json'), JSON.stringify(out, null, 2) + '\n');
    }
  } finally { await fs.rm(cacheDir, { recursive: true, force: true }); }
  if (failed) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
