'use strict';

const { createTracker } = require('./src/tracker');
const { TrackerError } = require('./src/client');
const { LiveError, mergeCodeDocs, GAME_TRACKER_ORIGIN } = require('./src/gametracker-live');

// Default CommonJS export: const APEX = require('@nekosuneprojects/apex-api')
module.exports = createTracker;
module.exports.createTracker = createTracker;
module.exports.TrackerError = TrackerError;
module.exports.LiveError = LiveError;
module.exports.mergeCodeDocs = mergeCodeDocs;
module.exports.GAME_TRACKER_ORIGIN = GAME_TRACKER_ORIGIN;
