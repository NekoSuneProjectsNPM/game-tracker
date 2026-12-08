'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const Game = require('../index');
const source = require('../src/data-source');

const offline = async () => { throw new Error('network disabled in tests'); };

test('fortnite package is configured for its JsonData folder and live slugs', () => {
  assert.equal(source.gameId, "fortnite");
  assert.deepEqual([...source.live.codeGames], ["fortnite"]);
  assert.deepEqual([...source.live.worldGames], ["fortnite-shop"]);
});

test('fortnite works offline from bundled JSON', async () => {
  const cacheDir = await fs.mkdtemp(path.join(os.tmpdir(), 'fortnite-test-'));
  try {
    const tracker = Game({ cacheDir, live: false, fetchImpl: offline });
    assert.equal((await tracker.About()).name, "Fortnite");
    const doc = await tracker.codes.snapshot();
    for (const key of ['Active', 'Expired', 'Unknown']) assert.ok(Array.isArray(doc[key]), key);
    assert.equal(typeof tracker.codes.watch, 'function');
    await assert.rejects(tracker.world(), /disabled|No cached/);
  } finally { await fs.rm(cacheDir, { recursive: true, force: true }); }
});
