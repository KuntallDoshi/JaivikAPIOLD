const express = require('express');
const router = express.Router();
const { getDashboardSummary } = require('../controllers/dashboardController');
const { protect } = require('../middlewares/authMiddleware');

// Route: GET /api/dashboard/summary
// Protected so only logged-in users can see the stats
router.get('/summary', protect, getDashboardSummary);

module.exports = router;