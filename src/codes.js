'use strict';
/*
 * Redeem / creator codes for one game, in layers:
 *   1. live NekoSune Game Tracker feed (cached on disk, refreshed when stale)   -> src/gametracker-live.js
 *   2. JsonData codes/games/<game>.json synced from GitHub (cached on disk)
 *   3. data/codes/<game>.json bundled in the npm package (works offline)
 * Every read returns { Active, Expired, Unknown } with the live layer merged over the archive.
 */
const path = require('node:path');
const { createDataStore } = require('./data-store');

const GROUPS = Object.freeze({ active: 'Active', expired: 'Expired', unknown: 'Unknown' });
const lower = value => String(value ?? '').normalize('NFKC').trim().toLowerCase();
const EMPTY = () => ({ Active: [], Expired: [], Unknown: [] });

function createCodes({ game, gameId, live, cacheDir, githubToken, fetchImpl } = {}) {
  if (typeof game !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(game)) throw new TypeError('Valid code game slug required');
  const FILE = game + '.json';
  const data = createDataStore({
    gameId: gameId + '-codes', cacheDir: cacheDir ? path.join(cacheDir, '.codes') : undefined, githubToken, fetchImpl,
    bundledDir: path.join(__dirname, '..', 'data', 'codes'),
    github: { owner: 'NekoSuneProjectsNPM', repo: 'game-tracker', branch: 'JsonData', directory: 'codes/games' },
    syncFiles: [FILE],
  });

  async function archive({ refresh = false, signal } = {}) {
    if (refresh) { try { await data.sync({ signal }); } catch (error) { if (refresh === 'strict') throw error; } }
    try {
      const doc = await data.get(FILE);
      if (!Array.isArray(doc.Active) || !Array.isArray(doc.Expired)) throw new Error('Invalid code JSON for ' + game);
      return { ...doc, Unknown: Array.isArray(doc.Unknown) ? doc.Unknown : [] };
    } catch (error) {
      if (error.code === 'ENOENT') return EMPTY();
      throw error;
    }
  }

  /**
   * The merged document. Options:
   *   live: 'auto' (default, refresh when the live cache is stale) | true (always download) | false (archive only)
   *   refresh: true also re-syncs the JsonData archive from GitHub
   */
  async function snapshot({ live: liveMode = 'auto', refresh = false, signal } = {}) {
    const doc = await archive({ refresh, signal });
    if (!live || liveMode === false) return doc;
    return live.overlay(doc, game, { refresh: refresh === true ? true : liveMode, signal });
  }

  function filter(rows, { status, category, claimType, hasCode, limit } = {}) {
    if (status !== undefined && !Object.hasOwn(GROUPS, lower(status))) throw new RangeError('status must be active, expired or unknown');
    if (hasCode !== undefined && typeof hasCode !== 'boolean') throw new TypeError('hasCode must be boolean');
    if (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > 10000)) throw new RangeError('limit must be 1-10000');
    return rows.filter(row =>
      (status === undefined || lower(row.status) === lower(status)) &&
      (category === undefined || lower(row.category) === lower(category)) &&
      (claimType === undefined || lower(row.claimType) === lower(claimType)) &&
      (hasCode === undefined || Boolean(row.code) === hasCode)
    ).slice(0, limit ?? rows.length);
  }
  async function all(options = {}) {
    const doc = await snapshot(options);
    return filter([...doc.Active, ...doc.Expired, ...doc.Unknown], options);
  }
  async function group(name, options = {}) { return filter((await snapshot(options))[GROUPS[name]], options); }
  async function get(value, options = {}) {
    if (typeof value !== 'string' && !Number.isSafeInteger(value)) throw new TypeError('Code or numeric ID required');
    const needle = lower(value);
    if (!needle) throw new TypeError('Nonempty code required');
    const found = (await all(options)).find(row => lower(row.code) === needle || lower(row.id) === needle);
    if (!found) throw Object.assign(new Error('Code not found: ' + value), { code: 'NOT_FOUND' });
    return found;
  }
  async function search(query, options = {}) {
    if (typeof query !== 'string' || !query.trim()) throw new TypeError('Code search query required');
    const needle = lower(query);
    const results = (await all(options)).filter(row =>
      [row.code, row.category, row.status, row.verificationStatus, row.redeemLocation, ...(row.items || []).map(item => item?.name)]
        .some(value => lower(value).includes(needle)));
    return { query, total: results.length, results };
  }
  /** Poll the website; 'codes' events carry the merged document (archive + live). */
  function watch(options = {}) {
    if (!live) throw new Error('Live updates are not available for this package');
    return live.watch({ world: false, ...options, games: [game], merge: async () => live.overlay(await archive(), game, { refresh: false }) });
  }

  return Object.freeze({
    game, archive, snapshot, all, get, search, watch, data,
    active: options => group('active', options),
    expired: options => group('expired', options),
    unknown: options => group('unknown', options),
    sync: async options => ({ archive: await data.sync(options), live: live ? await live.codes(game, { ...options, refresh: true }).then(e => e && { fetchedAt: e.fetchedAt }) : null }),
  });
}

module.exports = { createCodes };
