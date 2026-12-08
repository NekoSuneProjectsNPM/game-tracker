'use strict';
const provider = require('./provider');
const dataSource = require('./data-source');
const { createDataStore } = require('./data-store');
const { createCatalog } = require('./catalog');
const { createClient, TrackerError } = require('./client');
const { createCodes } = require('./codes');
const { createLiveFeed } = require('./gametracker-live');

/**
 * Options:
 *   apiKey            the game provider's key, only for providers that need one (src/provider.js)
 *   gameTrackerApiKey optional NekoSune Game Tracker key (nst_...); codes work without it
 *   live              false = never contact gametracker.nekosunevr.co.uk (also NEKOSUNE_GAMETRACKER_LIVE=0)
 *   liveMaxAgeMs      how old cached live codes may be before a read refreshes them (default 10 min)
 *   cacheDir, githubToken, timeoutMs, fetchImpl
 */
function createTracker({ apiKey, gameTrackerApiKey, live, liveMaxAgeMs, timeoutMs, fetchImpl, cacheDir, githubToken } = {}) {
  const request = createClient(provider, { apiKey, timeoutMs, fetchImpl });
  const data = createDataStore({ ...dataSource, live: undefined, fetchImpl, cacheDir, githubToken });
  const catalog = createCatalog(data);
  const { codeGames = [], worldGames = [] } = dataSource.live || {};
  const feed = createLiveFeed({
    gameId: dataSource.gameId, codeGames, worldGames, cacheDir, apiKey: gameTrackerApiKey, fetchImpl, live,
    ...(timeoutMs ? { timeoutMs } : {}), ...(liveMaxAgeMs !== undefined ? { maxAgeMs: liveMaxAgeMs } : {}),
  });
  const codeBooks = Object.fromEntries(codeGames.map(game =>
    [game, createCodes({ game, gameId: dataSource.gameId, live: feed, cacheDir, githubToken, fetchImpl })]));

  async function character(id, options = {}) {
    try { return await catalog.character(id); }
    catch (error) {
      if (error.code !== 'NOT_FOUND' || options.refresh === false) throw error;
      await data.sync({ signal: options.signal });
      return catalog.character(id);
    }
  }
  async function search(query, options = {}) {
    if (options.refresh === true) await data.sync({ signal: options.signal });
    return catalog.search(query, options);
  }
  function codesFor(game = codeGames[0]) {
    const book = game && codeBooks[game];
    if (!book) throw new TrackerError(codeGames.length ? 'Unknown code game "' + game + '". Use one of: ' + codeGames.join(', ') : 'This game has no redeem-code feed');
    return book;
  }
  /** Watch codes and world data for every game in this package. See README "Live updates". */
  function watch(options = {}) {
    return feed.watch({
      ...options,
      merge: async (game, liveDoc) => (codeBooks[game] ? feed.overlay(await codeBooks[game].archive(), game, { refresh: false }) : liveDoc),
    });
  }

  return Object.freeze({
    data,
    search,
    About: () => data.get('meta.json'),
    character,
    item: catalog.item,
    code: catalog.code,
    map: catalog.map,
    record: catalog.get,
    codes: codeGames.length ? codesFor() : null,
    codesFor,
    world: (slug, options) => feed.world(slug, options),
    watch,
    live: feed,
    async getPlayerStats(playerId, options) {
      if (typeof playerId !== 'string' || !playerId.trim()) throw new TypeError('playerId must be a non-empty string');
      if (typeof provider.routes.playerStats !== 'function') {
        throw new TrackerError('getPlayerStats is not implemented for this provider. Define it in src/provider.js.');
      }
      return request(provider.routes.playerStats(playerId), options);
    },
  });
}
module.exports = { createTracker, TrackerError };
