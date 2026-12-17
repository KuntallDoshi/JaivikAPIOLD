const path = require('path');

// The only API attachment storage is uploads beside server.js.
// src/uploads contains demo files and must never be a read/write fallback.
const uploadDirectory = path.resolve(__dirname, '..', '..', 'uploads');

module.exports = { uploadDirectory };
