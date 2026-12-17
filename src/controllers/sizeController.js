// src/controllers/sizeController.js
const { sql } = require('../config/db');

const getSizes = async (req, res) => {
    try {
       const result = await sql.query`
    SELECT 
        ProductSizeID, ProductName, ProductSize, 
        InstallationChargesUpto40Kms, InstallationChargesAbove40Kms, 
        RepairChargesUpto40Kms, RepairChargesAbove40Kms
    FROM tbl_ProductSizeMaster 
    ORDER BY ProductSizeID DESC
`;
        res.status(200).json(result.recordset);
    } catch (error) {
        console.error('Error fetching sizes:', error);
        res.status(500).json({ message: 'Error fetching sizes', error: error.message });
    }
};

const saveSize = async (req, res) => {
    const { id, productName, productSize, instUpto, instAbove, repUpto, repAbove } = req.body;

    try {
        if (id) {
            await sql.query`
                UPDATE tbl_ProductSizeMaster 
                SET ProductName=${productName}, 
                    ProductSize=${productSize},
                    InstallationChargesUpto40Kms=${instUpto},
                    InstallationChargesAbove40Kms=${instAbove},
                    RepairChargesUpto40Kms=${repUpto},
                    RepairChargesAbove40Kms=${repAbove}
                WHERE ProductSizeID=${id}
            `;
            res.status(200).json({ message: 'Size updated successfully' });
        } else {
            await sql.query`
                INSERT INTO tbl_ProductSizeMaster 
                (ProductName, ProductSize, InstallationChargesUpto40Kms, InstallationChargesAbove40Kms, RepairChargesUpto40Kms, RepairChargesAbove40Kms)
                VALUES (${productName}, ${productSize}, ${instUpto}, ${instAbove}, ${repUpto}, ${repAbove})
            `;
            res.status(201).json({ message: 'Size created successfully' });
        }
    } catch (error) {
        console.error('Error saving size:', error);
        res.status(500).json({ message: 'Error saving size', error: error.message });
    }
};

const deleteSize = async (req, res) => {
    const { id } = req.params;
    try {
        await sql.query`DELETE FROM tbl_ProductSizeMaster WHERE ProductSizeID = ${id}`;
        res.status(200).json({ message: 'Size deleted successfully' });
    } catch (error) {
        res.status(500).json({ message: 'Error deleting size', error: error.message });
    }
};

module.exports = { getSizes, saveSize, deleteSize };