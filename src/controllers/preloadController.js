// src/controllers/preloadController.js
const { sql } = require('../config/db');
const apiCache = require('../utils/cache');

const getPreloadData = async (req, res) => {
    const cacheKey = 'preloadData';

    try {
        if (apiCache.has(cacheKey)) {
            console.log('Serving Preload Data from Cache');
            return res.status(200).json(apiCache.get(cacheKey));
        }

        // Run multiple queries simultaneously for better performance
        const [categories, sizes, franchises, dealers] = await Promise.all([
            sql.query`SELECT * FROM tbl_CategoryMaster`,
            sql.query`SELECT * FROM tbl_ProductSizeMaster`,
            sql.query`SELECT * FROM tbl_FranchiseDetail`,
            sql.query`SELECT * FROM tbl_DealerMaster`
        ]);

        const preloadData = {
            categories: categories.recordset,
            sizes: sizes.recordset,
            franchises: franchises.recordset,
            dealers: dealers.recordset
        };

        // Cache this for a long time since master data rarely changes
        apiCache.set(cacheKey, preloadData, 3600); // Cache for 1 hour

        res.status(200).json(preloadData);
    } catch (error) {
        console.error('Error fetching preload data:', error);
        res.status(500).json({ message: 'Server Error fetching preload data', error: error.message });
    }
};

module.exports = { getPreloadData };