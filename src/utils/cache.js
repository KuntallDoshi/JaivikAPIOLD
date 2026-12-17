// src/utils/cache.js
const NodeCache = require('node-cache');
// Standard TTL (Time To Live) is 5 minutes (300 seconds)
const apiCache = new NodeCache({ stdTTL: 300, checkperiod: 320 });

module.exports = apiCache;