'use strict';
/*
 * Live data from NekoSune Game Tracker (https://gametracker.nekosunevr.co.uk), keyless.
 *
 * - Codes: GET /api/public/codes/{game}  ({ Active, Expired, Unknown }, same records as JsonData codes/games/*.json).
 *   With an optional NekoSune API key (nst_...) it can also read /api/v1/codes/{game}.
 * - World pages that need no game key: GET /api/game-tracker?game={slug} (Helldivers 2, Warframe, ARC Raiders, ...).
 *
 * Every successful response is written to a local JSON cache, so the package keeps working offline and after the
 * website is unreachable. Live code records are merged over the bundled/GitHub JsonData archive: website records win,
 * except that "expired" is final (a code never goes back to active) and a past expiresAt always means expired.
 * The website origin is fixed on purpose: packages do not accept a caller-supplied API URL.
 *
 * This file is identical in every @nekosuneprojects/*-api package. Change it in TEMPLATE and copy it out.
 */
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');

const ORIGIN = 'https://gametracker.nekosunevr.co.uk';
const GROUPS = Object.freeze({ active: 'Active', expired: 'Expired', unknown: 'Unknown' });
const SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/;
const MAX_BYTES = 8 * 1024 * 1024;

class LiveError extends Error {
  constructor(message, { status, cause } = {}) {
    super(message, { cause });
    this.name = 'LiveError';
    if (status !== undefined) this.status = status;
  }
}

const lower = value => String(value ?? '').trim().toLowerCase();
const keyOf = row => (row && row.code ? 'code:' + lower(row.code) : 'id:' + lower(row && row.id));
const disabledByEnv = () => ['0', 'false', 'off', 'no'].includes(lower(process.env.NEKOSUNE_GAMETRACKER_LIVE));

function isCodeDoc(doc) {
  return Boolean(doc) && typeof doc === 'object' && Array.isArray(doc.Active) && Array.isArray(doc.Expired);
}

function expiredByTime(row, now) {
  const at = row && row.expiry && row.expiry.expiresAt ? Date.parse(row.expiry.expiresAt) : NaN;
  return Number.isFinite(at) && at <= now;
}

function statusOf(row, now) {
  if (lower(row.status) === 'expired' || expiredByTime(row, now)) return 'expired';
  return lower(row.status) === 'active' ? 'active' : 'unknown';
}

function withStatus(row, status) {
  if (lower(row.status) === status && (status !== 'expired' || !row.expiry || row.expiry.expired !== false)) return row;
  const next = { ...row, status };
  if (status === 'expired' && row.expiry) next.expiry = { ...row.expiry, expired: true };
  return next;
}

/**
 * Merge a live { Active, Expired, Unknown } document over a local one.
 * Live fields win; "expired" from either side wins; codes only in the local archive are kept.
 */
function mergeCodeDocs(local, live, { now = Date.now() } = {}) {
  const base = isCodeDoc(local) ? local : { Active: [], Expired: [], Unknown: [] };
  if (!isCodeDoc(live)) return base;
  const rows = new Map();
  const add = (row, fromLive) => {
    if (!row || typeof row !== 'object') return;
    const key = keyOf(row);
    const old = rows.get(key);
    if (!old) { rows.set(key, row); return; }
    const merged = fromLive ? { ...old, ...row } : { ...row, ...old };
    const eitherExpired = statusOf(old, now) === 'expired' || statusOf(row, now) === 'expired';
    rows.set(key, eitherExpired ? withStatus(merged, 'expired') : merged);
  };
  for (const group of Object.values(GROUPS)) for (const row of live[group] || []) add(row, true);
  for (const group of Object.values(GROUPS)) for (const row of base[group] || []) add(row, false);
  const out = { ...base, Active: [], Expired: [], Unknown: [] };
  for (const row of rows.values()) {
    const status = statusOf(row, now);
    out[GROUPS[status]].push(withStatus(row, status));
  }
  return out;
}

/** Codes that are new in Active, and codes that moved out of Active, between two documents. */
function diffCodeDocs(before, after) {
  const index = doc => new Map((isCodeDoc(doc) ? doc.Active : []).map(row => [keyOf(row), row]));
  const was = index(before), now = index(after);
  const added = [...now].filter(([key]) => !was.has(key)).map(([, row]) => row);
  const removed = [...was].filter(([key]) => !now.has(key)).map(([, row]) => row);
  const statusByKey = new Map();
  if (isCodeDoc(after)) for (const group of Object.values(GROUPS)) for (const row of after[group] || []) statusByKey.set(keyOf(row), lower(row.status));
  const expired = removed.filter(row => statusByKey.get(keyOf(row)) === 'expired');
  return { added, expired, removed, changed: added.length > 0 || removed.length > 0 };
}

function combineSignals(signals) {
  const list = signals.filter(Boolean);
  if (list.length < 2) return list[0];
  if (typeof AbortSignal.any === 'function') return AbortSignal.any(list);
  const controller = new AbortController();
  for (const s of list) {
    if (s.aborted) { controller.abort(s.reason); break; }
    s.addEventListener('abort', () => controller.abort(s.reason), { once: true });
  }
  return controller.signal;
}

function createLiveFeed({
  gameId, codeGames = [], worldGames = [], cacheDir, apiKey, fetchImpl = globalThis.fetch,
  timeoutMs = 10000, maxAgeMs = 10 * 60 * 1000, live,
} = {}) {
  if (typeof gameId !== 'string' || !/^[a-z0-9][a-z0-9_-]*$/.test(gameId)) throw new TypeError('Valid gameId required');
  for (const slug of [...codeGames, ...worldGames]) if (!SLUG.test(slug)) throw new TypeError('Invalid live game slug: ' + slug);
  if (apiKey !== undefined && apiKey !== null && (typeof apiKey !== 'string' || !apiKey.startsWith('nst_'))) {
    throw new TypeError('gameTrackerApiKey must be a NekoSune Game Tracker key starting with nst_');
  }
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new TypeError('timeoutMs must be positive');
  if (!Number.isFinite(maxAgeMs) || maxAgeMs < 0) throw new TypeError('maxAgeMs must be zero or positive');
  // live: true/false is explicit; left undefined, NEKOSUNE_GAMETRACKER_LIVE=0 turns live data off.
  const enabled = live === undefined || live === null ? !disabledByEnv() : live !== false;
  const cache = path.resolve(cacheDir ? path.join(cacheDir, '.live') : path.join(os.homedir(), '.cache', 'nekosune-game-tracker', gameId + '-live'));
  const inflight = new Map();
  const state = { lastError: null, lastFetchAt: null };

  async function atomicWrite(file, content) {
    await fs.mkdir(path.dirname(file), { recursive: true });
    const tmp = file + '.' + process.pid + '.' + crypto.randomBytes(6).toString('hex') + '.tmp';
    try { await fs.writeFile(tmp, content); await fs.rename(tmp, file); }
    catch (err) { await fs.rm(tmp, { force: true }); throw err; }
  }
  async function readCache(kind, slug) {
    try {
      const entry = JSON.parse(await fs.readFile(path.join(cache, kind, slug + '.json'), 'utf8'));
      return entry && typeof entry === 'object' && 'data' in entry ? entry : null;
    } catch (err) { if (err.code === 'ENOENT' || err instanceof SyntaxError) return null; throw err; }
  }
  async function writeCache(kind, slug, entry) {
    await atomicWrite(path.join(cache, kind, slug + '.json'), JSON.stringify(entry, null, 2) + '\n');
  }

  async function getJson(route, { signal, headers = {} } = {}) {
    if (typeof fetchImpl !== 'function') throw new LiveError('fetch is required (Node.js 18+)');
    const url = new URL(route, ORIGIN);
    if (url.origin !== ORIGIN) throw new LiveError('Cross-origin live route blocked');
    let response;
    try {
      response = await fetchImpl(url, {
        headers: { Accept: 'application/json', 'User-Agent': 'NekoSune-Game-Tracker-npm', ...headers },
        signal: combineSignals([AbortSignal.timeout(timeoutMs), signal]),
      });
    } catch (cause) { throw new LiveError('Game Tracker request failed', { cause }); }
    const type = String(response.headers?.get?.('content-type') || 'application/json');
    if (!response.ok) throw new LiveError('Game Tracker returned HTTP ' + response.status, { status: response.status });
    if (!type.includes('json')) throw new LiveError('Game Tracker returned ' + type + ', not JSON', { status: response.status });
    const text = await response.text();
    if (text.length > MAX_BYTES) throw new LiveError('Game Tracker response too large');
    try { return JSON.parse(text); } catch (cause) { throw new LiveError('Game Tracker returned invalid JSON', { cause }); }
  }

  function once(key, run) {
    if (inflight.has(key)) return inflight.get(key);
    const job = run().finally(() => inflight.delete(key));
    inflight.set(key, job);
    return job;
  }

  /** Download one game's codes from the website (public feed, then the keyed v1 API if a key was given). */
  function fetchCodes(game, { signal } = {}) {
    if (!SLUG.test(game)) throw new TypeError('Invalid code game slug');
    return once('codes:' + game, async () => {
      const attempts = [() => getJson('/api/public/codes/' + encodeURIComponent(game), { signal })];
      if (apiKey) attempts.push(() => getJson('/api/v1/codes/' + encodeURIComponent(game) + '?includeUnknown=1&timezone=UTC', { signal, headers: { Authorization: 'Bearer ' + apiKey } }));
      let lastError;
      for (const attempt of attempts) {
        try {
          const body = await attempt();
          if (!isCodeDoc(body)) throw new LiveError('Game Tracker codes response has no Active/Expired lists');
          const doc = { game: body.game || game, Active: body.Active, Expired: body.Expired, Unknown: Array.isArray(body.Unknown) ? body.Unknown : [] };
          const entry = { source: ORIGIN, game, fetchedAt: new Date().toISOString(), data: doc };
          await writeCache('codes', game, entry);
          state.lastFetchAt = entry.fetchedAt; state.lastError = null;
          return entry;
        } catch (error) { lastError = error; if (signal?.aborted) break; }
      }
      state.lastError = lastError ? lastError.message : null;
      throw lastError;
    });
  }

  /**
   * Cached live codes for `game`. refresh: true always downloads; refresh: 'auto' (default) downloads when the
   * cache is older than maxAgeMs; refresh: false only reads the cache. Network failures fall back to the cache.
   */
  async function liveCodes(game, { refresh = 'auto', signal, throwOnError = false } = {}) {
    const cached = await readCache('codes', game);
    const age = cached ? Date.now() - Date.parse(cached.fetchedAt) : Infinity;
    const wants = enabled && (refresh === true || (refresh === 'auto' && !(age <= maxAgeMs)));
    if (wants) {
      try { return await fetchCodes(game, { signal }); }
      catch (error) { if (throwOnError) throw error; }
    }
    return cached && isCodeDoc(cached.data) ? cached : null;
  }

  /** Merge live website codes over a local JsonData document. Returns the local document if no live data exists. */
  async function overlay(localDoc, game, options = {}) {
    if (!enabled && options.refresh !== true) return localDoc;
    const entry = await liveCodes(game, options);
    return entry ? mergeCodeDocs(localDoc, entry.data) : localDoc;
  }

  /** Live world/event page (no game API key needed): the website's tracker profile object. */
  async function world(slug = worldGames[0], { refresh = 'auto', signal, maxAgeMs: worldAge = 60 * 1000 } = {}) {
    if (!slug) throw new LiveError('This package has no live world tracker');
    if (!SLUG.test(slug)) throw new TypeError('Invalid world slug');
    const cached = await readCache('world', slug);
    const age = cached ? Date.now() - Date.parse(cached.fetchedAt) : Infinity;
    if (enabled && (refresh === true || (refresh === 'auto' && !(age <= worldAge)))) {
      try {
        return await once('world:' + slug, async () => {
          const body = await getJson('/api/game-tracker?game=' + encodeURIComponent(slug), { signal });
          if (!body || body.success !== true || !body.profile) throw new LiveError(body?.error || 'Game Tracker world response has no profile');
          const entry = { source: ORIGIN, game: slug, fetchedAt: body.fetchedAt || new Date().toISOString(), data: body.profile };
          await writeCache('world', slug, entry);
          state.lastFetchAt = new Date().toISOString(); state.lastError = null;
          return entry.data;
        });
      } catch (error) {
        state.lastError = error.message;
        if (!cached || refresh === true) throw error;
      }
    }
    if (!cached) throw new LiveError(enabled ? 'No cached world data for ' + slug : 'Live updates are disabled and no cached world data exists for ' + slug);
    return cached.data;
  }

  /** Keyless list of the website's live player trackers. */
  const catalog = ({ signal } = {}) => getJson('/api/v1/catalog', { signal });
  /** Keyless directory of every game with codes. */
  const directory = ({ signal } = {}) => getJson('/api/public/codes', { signal });

  /**
   * Poll the website and emit events when something changes. Returns an EventEmitter with stop().
   *   'codes'  { game, added, expired, removed, doc }   when Active codes change (first poll: every active code is "added")
   *   'world'  { game, profile }                         after each world refresh
   *   'error'  Error                                     a failed poll (the watcher keeps running)
   * merge(game, liveDoc) may return the document to diff (packages pass archive + live).
   * The timer is unref()'d, so it never keeps a process alive on its own.
   */
  function watch({ intervalMs = 5 * 60 * 1000, codes = true, games = codeGames, world: watchWorld = worldGames.length > 0, merge, immediate = true } = {}) {
    if (!Number.isFinite(intervalMs) || intervalMs < 30 * 1000) throw new RangeError('intervalMs must be at least 30000');
    const events = new EventEmitter();
    const previous = new Map();
    let timer = null, running = false, stopped = false;
    const tick = async () => {
      if (running || stopped) return;
      running = true;
      try {
        if (codes) for (const game of games) {
          try {
            const entry = await fetchCodes(game);
            const doc = typeof merge === 'function' ? await merge(game, entry.data) : entry.data;
            const change = diffCodeDocs(previous.get(game), doc);
            previous.set(game, doc);
            if (change.changed) events.emit('codes', { game, ...change, doc, fetchedAt: entry.fetchedAt });
          } catch (error) { if (events.listenerCount('error')) events.emit('error', error); }
        }
        if (watchWorld) for (const slug of worldGames) {
          try { events.emit('world', { game: slug, profile: await world(slug, { refresh: true }) }); }
          catch (error) { if (events.listenerCount('error')) events.emit('error', error); }
        }
      } finally { running = false; }
    };
    timer = setInterval(tick, intervalMs);
    timer.unref?.();
    if (immediate) setImmediate(tick);
    events.stop = () => { stopped = true; clearInterval(timer); };
    events.refresh = tick;
    return events;
  }

  return Object.freeze({
    origin: ORIGIN, enabled, cacheDir: cache, codeGames: Object.freeze([...codeGames]), worldGames: Object.freeze([...worldGames]),
    fetchCodes, codes: liveCodes, overlay, world, catalog, directory, watch,
    status: () => ({ enabled, origin: ORIGIN, ...state }),
  });
}

module.exports = { createLiveFeed, mergeCodeDocs, diffCodeDocs, LiveError, GAME_TRACKER_ORIGIN: ORIGIN };
