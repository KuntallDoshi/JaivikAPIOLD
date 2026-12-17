// src/routes/sizeRoutes.js
const express = require('express');
const router = express.Router();
const { getSizes, saveSize, deleteSize } = require('../controllers/sizeController');
const { protect } = require('../middlewares/authMiddleware'); // Ensure your auth middleware path is correct

// GET /api/sizes - Fetch all sizes
router.get('/', protect, getSizes);

// POST /api/sizes - Create or Update a size
router.post('/', protect, saveSize);

// DELETE /api/sizes/:id - Delete a size
router.delete('/:id', protect, deleteSize);

module.exports = router;