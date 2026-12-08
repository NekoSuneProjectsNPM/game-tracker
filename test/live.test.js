'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createLiveFeed, mergeCodeDocs, diffCodeDocs } = require('../src/gametracker-live');

const json = (body, status = 200) => ({ ok: status < 400, status, headers: new Map([['content-type', 'application/json']]), text: async () => JSON.stringify(body) });
const html = status => ({ ok: false, status, headers: new Map([['content-type', 'text/html']]), text: async () => '<html>' });
const row = (code, status, extra = {}) => ({ id: code, code, status, category: 'redeem-code', ...extra });

async function tmp() { return fs.mkdtemp(path.join(os.tmpdir(), 'gt-live-')); }

test('merge: live wins, expired is final, past expiry expires, archive-only codes are kept', () => {
  const local = { Active: [row('OLD', 'active'), row('GONE', 'active')], Expired: [row('DEAD', 'expired')], Unknown: [] };
  const live = { Active: [row('NEW', 'active'), row('DEAD', 'active'), row('PAST', 'active', { expiry: { expiresAt: '2000-01-01T00:00:00Z' } })], Expired: [row('GONE', 'expired')], Unknown: [] };
  const merged = mergeCodeDocs(local, live);
  assert.deepEqual(merged.Active.map(r => r.code).sort(), ['NEW', 'OLD']);
  assert.deepEqual(merged.Expired.map(r => r.code).sort(), ['DEAD', 'GONE', 'PAST']);
  assert.equal(merged.Expired.find(r => r.code === 'PAST').expiry.expired, true);
});

test('diff reports added and expired active codes', () => {
  const before = { Active: [row('A', 'active'), row('B', 'active')], Expired: [], Unknown: [] };
  const after = { Active: [row('A', 'active'), row('C', 'active')], Expired: [row('B', 'expired')], Unknown: [] };
  const d = diffCodeDocs(before, after);
  assert.deepEqual(d.added.map(r => r.code), ['C']);
  assert.deepEqual(d.expired.map(r => r.code), ['B']);
  assert.equal(d.changed, true);
});

test('codes come from the keyless public feed, are cached, and survive going offline', async () => {
  const dir = await tmp();
  const urls = [];
  try {
    const online = createLiveFeed({ live: true, gameId: 'sample', codeGames: ['sample-game'], cacheDir: dir, fetchImpl: async url => {
      urls.push(String(url));
      return json({ success: true, game: 'sample-game', Active: [row('LIVE1', 'active')], Expired: [], Unknown: [] });
    } });
    const merged = await online.overlay({ Active: [], Expired: [row('ARCHIVE', 'expired')], Unknown: [] }, 'sample-game');
    assert.deepEqual(merged.Active.map(r => r.code), ['LIVE1']);
    assert.deepEqual(merged.Expired.map(r => r.code), ['ARCHIVE']);
    assert.equal(urls[0], 'https://gametracker.nekosunevr.co.uk/api/public/codes/sample-game');
    await online.overlay({ Active: [], Expired: [], Unknown: [] }, 'sample-game');
    assert.equal(urls.length, 1, 'fresh cache is reused');

    const offline = createLiveFeed({ live: true, gameId: 'sample', codeGames: ['sample-game'], cacheDir: dir, maxAgeMs: 0, fetchImpl: async () => { throw new Error('offline'); } });
    const cached = await offline.overlay({ Active: [], Expired: [], Unknown: [] }, 'sample-game');
    assert.deepEqual(cached.Active.map(r => r.code), ['LIVE1']);
    assert.match(offline.status().lastError, /failed/);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test('falls back to the keyed v1 API when the public feed is missing', async () => {
  const dir = await tmp();
  const seen = [];
  try {
    const feed = createLiveFeed({ live: true, gameId: 'sample', codeGames: ['g'], cacheDir: dir, apiKey: 'nst_test', fetchImpl: async (url, init) => {
      seen.push([String(url), init.headers.Authorization]);
      return String(url).includes('/api/public/') ? html(404) : json({ success: true, Active: [row('K', 'active')], Expired: [] });
    } });
    const entry = await feed.fetchCodes('g');
    assert.deepEqual(entry.data.Active.map(r => r.code), ['K']);
    assert.deepEqual(entry.data.Unknown, []);
    assert.equal(seen[1][0], 'https://gametracker.nekosunevr.co.uk/api/v1/codes/g?includeUnknown=1&timezone=UTC');
    assert.equal(seen[1][1], 'Bearer nst_test');
    assert.throws(() => createLiveFeed({ live: true, gameId: 'sample', apiKey: 'wrong' }), /nst_/);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test('world data is keyless and cached; live:false never touches the network', async () => {
  const dir = await tmp();
  try {
    let calls = 0;
    const feed = createLiveFeed({ live: true, gameId: 'sample', worldGames: ['helldivers-2'], cacheDir: dir, fetchImpl: async url => {
      calls++;
      assert.equal(String(url), 'https://gametracker.nekosunevr.co.uk/api/game-tracker?game=helldivers-2');
      return json({ success: true, fetchedAt: new Date().toISOString(), profile: { gameName: 'Helldivers 2', highlights: [] } });
    } });
    assert.equal((await feed.world()).gameName, 'Helldivers 2');
    assert.equal((await feed.world()).gameName, 'Helldivers 2');
    assert.equal(calls, 1);
    const off = createLiveFeed({ live: true, gameId: 'sample', worldGames: ['helldivers-2'], cacheDir: dir, live: false, fetchImpl: async () => { throw new Error('must not fetch'); } });
    assert.equal((await off.world()).gameName, 'Helldivers 2');
    assert.equal(off.enabled, false);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test('watch emits codes events and stops cleanly', async () => {
  const dir = await tmp();
  let round = 0;
  try {
    const feed = createLiveFeed({ live: true, gameId: 'sample', codeGames: ['g'], cacheDir: dir, fetchImpl: async () => {
      round++;
      return json({ success: true, Active: round === 1 ? [row('A', 'active')] : [row('B', 'active')], Expired: round === 1 ? [] : [row('A', 'expired')] });
    } });
    const watcher = feed.watch({ intervalMs: 60000, immediate: false });
    const events = [];
    watcher.on('codes', e => events.push(e));
    await watcher.refresh();
    await watcher.refresh();
    watcher.stop();
    assert.deepEqual(events.map(e => e.added.map(r => r.code)), [['A'], ['B']]);
    assert.deepEqual(events[1].expired.map(r => r.code), ['A']);
    assert.throws(() => feed.watch({ intervalMs: 10 }), RangeError);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});
