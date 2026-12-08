'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const Game = require('../index');
const source = require('../src/data-source');

const offline = async () => { throw new Error('network disabled in tests'); };

test('toweroffantasy package is configured for its JsonData folder and live slugs', () => {
  assert.equal(source.gameId, "toweroffantasy");
  assert.deepEqual([...source.live.codeGames], ["tower-of-fantasy"]);
  assert.deepEqual([...source.live.worldGames], []);
});

test('toweroffantasy works offline from bundled JSON', async () => {
  const cacheDir = await fs.mkdtemp(path.join(os.tmpdir(), 'toweroffantasy-test-'));
  try {
    const tracker = Game({ cacheDir, live: false, fetchImpl: offline });
    assert.equal((await tracker.About()).name, "Tower of Fantasy");
    const doc = await tracker.codes.snapshot();
    for (const key of ['Active', 'Expired', 'Unknown']) assert.ok(Array.isArray(doc[key]), key);
    assert.equal(typeof tracker.codes.watch, 'function');
  } finally { await fs.rm(cacheDir, { recursive: true, force: true }); }
});
