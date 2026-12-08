'use strict';
const path = require('node:path');

// On each game package branch, change these with `node scripts/configure-game.js` (see README).
// All JSON comes from JsonData in THIS repository, never gaming-infos.
// "template" has no production JSON. Example gameId: "warframe".
const gameId = 'template';
module.exports = Object.freeze({
  gameId,
  bundledDir: path.join(__dirname, '..', 'data'),
  github: {
    owner: 'NekoSuneProjectsNPM',
    repo: 'game-tracker',
    branch: 'JsonData',
    directory: 'games/' + gameId
  },
  // Live, keyless data from https://gametracker.nekosunevr.co.uk (src/gametracker-live.js).
  // codeGames: slugs of /api/public/codes/{game} (JsonData codes/games/<slug>.json). The first is the default.
  // worldGames: slugs of keyless world trackers on /api/game-tracker?game={slug} (Helldivers 2, ARC Raiders, ...).
  // Only list slugs the website actually serves; leave a list empty when the game has none.
  live: Object.freeze({
    codeGames: Object.freeze([]),
    worldGames: Object.freeze([]),
  }),
});
