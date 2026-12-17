const express = require('express');
const router = express.Router();
const { getFranchises, saveFranchise } = require('../controllers/franchiseController');
const { protect } = require('../middlewares/authMiddleware');

router.get('/', protect, getFranchises);
router.post('/', protect, saveFranchise);

module.exports = router;