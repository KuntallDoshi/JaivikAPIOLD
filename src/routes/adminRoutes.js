const express = require('express');
const router = express.Router();
const { 
    getUserRights, saveUserRights, getUserLogs, 
    getDealers, saveDealer, getCustomerHistory, getRegisteredProducts 
} = require('../controllers/adminController');
const { protect } = require('../middlewares/authMiddleware');

// 1. User Rights
router.get('/rights/:userId', protect, getUserRights);
router.post('/rights', protect, saveUserRights);

// 2. User Logs
router.get('/logs', protect, getUserLogs);

// 3. Dealers
router.get('/dealers', protect, getDealers);
router.post('/dealers', protect, saveDealer);

// 4. Customer History
router.get('/customer-history', protect, getCustomerHistory);

// 5. Registered Products
router.get('/registered-products', protect, getRegisteredProducts);

module.exports = router;