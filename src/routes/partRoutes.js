const express = require('express');
const router = express.Router();

// 🚀 FIXED: Imported setupDatabase
const { getParts, updateStock, getPartLogs, setupDatabase } = require('../controllers/partController');

// 🚀 FIXED: Created a route you can hit from your browser
router.get('/setup-db', setupDatabase);

router.get('/', getParts);
router.post('/stock', updateStock);
router.get('/logs', getPartLogs);

module.exports = router;