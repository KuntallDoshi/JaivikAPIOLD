// src/routes/productRoutes.js
const express = require('express');
const router = express.Router();
const { getProducts, createProduct, updateProduct, deleteProduct, uploadPartImage } = require('../controllers/productController');
const { protect } = require('../middlewares/authMiddleware');

router.get('/', getProducts);
router.post('/', protect, createProduct);
router.put('/:id', protect, updateProduct);
router.delete('/:id', protect, deleteProduct);

// 🚀 NEW: upload a single part image, returns { imgPath }
router.post('/upload-part-image', protect, ...uploadPartImage);

module.exports = router;