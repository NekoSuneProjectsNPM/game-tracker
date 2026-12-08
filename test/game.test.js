'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const Game = require('../index');
const source = require('../src/data-source');

const offline = async () => { throw new Error('network disabled in tests'); };

test('arcraiders package is configured for its JsonData folder and live slugs', () => {
  assert.equal(source.gameId, "arcraiders");
  assert.deepEqual([...source.live.codeGames], []);
  assert.deepEqual([...source.live.worldGames], ["arc-raiders","arc-raiders-items","arc-raiders-arcs","arc-raiders-quests","arc-raiders-traders"]);
});

test('arcraiders works offline from bundled JSON', async () => {
  const cacheDir = await fs.mkdtemp(path.join(os.tmpdir(), 'arcraiders-test-'));
  try {
    const tracker = Game({ cacheDir, live: false, fetchImpl: offline });
    assert.equal((await tracker.About()).name, "ARC Raiders");
    assert.equal(tracker.codes, null);
    await assert.rejects(tracker.world(), /disabled|No cached/);
  } finally { await fs.rm(cacheDir, { recursive: true, force: true }); }
});
