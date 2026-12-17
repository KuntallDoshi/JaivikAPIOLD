const express = require('express');
const router = express.Router();

const {
    getDealers,
    createDealer,
} = require('../controllers/dealerController');

// These forms are public-facing, so dealer search and dealer creation are
// available without JWT. The controller validates and sanitizes every value.
router.get('/', getDealers);
router.post('/', createDealer);

module.exports = router;