'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const Game = require('../index');
const source = require('../src/data-source');

const offline = async () => { throw new Error('network disabled in tests'); };

test('starcitizen package is configured for its JsonData folder and live slugs', () => {
  assert.equal(source.gameId, "starcitizen");
  assert.deepEqual([...source.live.codeGames], []);
  assert.deepEqual([...source.live.worldGames], ["star-citizen-world"]);
});

test('starcitizen works offline from bundled JSON', async () => {
  const cacheDir = await fs.mkdtemp(path.join(os.tmpdir(), 'starcitizen-test-'));
  try {
    const tracker = Game({ cacheDir, live: false, fetchImpl: offline });
    assert.equal((await tracker.About()).name, "Star Citizen");
    assert.equal(tracker.codes, null);
    await assert.rejects(tracker.world(), /disabled|No cached/);
  } finally { await fs.rm(cacheDir, { recursive: true, force: true }); }
});
