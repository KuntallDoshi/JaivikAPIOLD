// src/routes/userRoutes.js

const express = require('express');
const router = express.Router();

const {
    getUsers,
    saveUser,
    deleteUser,
    changeUserPassword,
} = require('../controllers/userController');

const {
    protect,
    userMasterRead,
    adminOnly,
} = require('../middlewares/authMiddleware');

// Admin, Manager and Customer Care can read User Master.
router.get('/', protect, userMasterRead, getUsers);

// Only Admin can create or edit users.
router.post('/', protect, adminOnly, saveUser);

// Only Admin can delete users.
router.delete('/:id', protect, adminOnly, deleteUser);

// Only Admin can change passwords.
router.post('/change-password', protect, adminOnly, changeUserPassword);

module.exports = router;
