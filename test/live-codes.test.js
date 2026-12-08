'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const Game = require('../index');
const config = require('../src/live-config');

const json = body => ({ ok: true, status: 200, headers: new Map([['content-type', 'application/json']]), text: async () => JSON.stringify(body) });
const offline = async () => { throw new Error('offline'); };

test('codes merge the live Game Tracker feed over the bundled archive', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), config.gameId + '-live-'));
  const urls = [];
  try {
    const online = Game({ codesCacheDir: dir, live: true, fetchImpl: async url => {
      urls.push(String(url));
      if (!String(url).startsWith('https://gametracker.nekosunevr.co.uk/')) throw new Error('unexpected ' + url);
      return json({ success: true, Active: [{ id: 'live-test', code: 'LIVETESTCODE', status: 'active', category: 'redeem-code' }], Expired: [], Unknown: [] });
    } });
    assert.ok((await online.codes.active()).some(row => row.code === 'LIVETESTCODE'));
    assert.equal(urls[0], 'https://gametracker.nekosunevr.co.uk/api/public/codes/' + config.live.codeGames[0]);
    assert.equal(typeof online.watch, 'function');

    const cachedOnly = Game({ codesCacheDir: dir, live: true, liveMaxAgeMs: 0, fetchImpl: offline });
    assert.ok((await cachedOnly.codes.active()).some(row => row.code === 'LIVETESTCODE'), 'offline reads use the cached feed');
    const archiveOnly = Game({ codesCacheDir: dir, live: false, fetchImpl: offline });
    assert.ok(!(await archiveOnly.codes.active()).some(row => row.code === 'LIVETESTCODE'));
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});
