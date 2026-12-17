// src/routes/preloadRoutes.js
const express = require('express');
const router = express.Router();
const { getPreloadData } = require('../controllers/preloadController');

// Route: GET /api/preload
router.get('/', getPreloadData);

module.exports = router;