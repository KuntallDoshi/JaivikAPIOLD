const { uploadDirectory } = require('../config/uploadStorage');
const { sql } = require('../config/db');
const apiCache = require('../utils/cache');
const path = require('path');
const fs = require('fs');
const multer = require('multer');

const uploadDir = path.join(uploadDirectory, 'product');
if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
}

const initDatabaseTables = async (retriesLeft = 6) => {
    try {
        await sql.query(`
            IF NOT EXISTS (SELECT * FROM sys.columns WHERE Name = N'OpeningStocks' AND Object_ID = Object_ID(N'tbl_ProductMaster'))
            BEGIN ALTER TABLE tbl_ProductMaster ADD OpeningStocks INT DEFAULT 0; END

            IF NOT EXISTS (SELECT * FROM sys.columns WHERE Name = N'OpeningDate' AND Object_ID = Object_ID(N'tbl_ProductMaster'))
            BEGIN ALTER TABLE tbl_ProductMaster ADD OpeningDate NVARCHAR(100); END

            IF NOT EXISTS (SELECT * FROM sys.columns WHERE Name = N'InstallationIncluded' AND Object_ID = Object_ID(N'tbl_ProductMaster'))
            BEGIN ALTER TABLE tbl_ProductMaster ADD InstallationIncluded NVARCHAR(50) DEFAULT 'Yes'; END

            IF NOT EXISTS (SELECT * FROM sys.columns WHERE Name = N'ProductContinue' AND Object_ID = Object_ID(N'tbl_ProductMaster'))
            BEGIN ALTER TABLE tbl_ProductMaster ADD ProductContinue NVARCHAR(50) DEFAULT 'Yes'; END

            IF OBJECT_ID('tbl_ProPart', 'U') IS NULL
            CREATE TABLE tbl_ProPart (
                ProPartID INT IDENTITY(1,1) PRIMARY KEY,
                ProductID INT,
                [Part] NVARCHAR(255),
                PartSpec NVARCHAR(MAX),
                ImgPath NVARCHAR(500)
            );
        `);
        console.log("✅ Database tables and columns verified.");
    } catch (e) {
        if (retriesLeft > 0) {
            setTimeout(() => initDatabaseTables(retriesLeft - 1), 5000);
        } else {
            console.error("❌ Failed to init tables after retries:", e.message);
        }
    }
};
setTimeout(() => initDatabaseTables(), 3000);

const cleanRecordset = (recordset) => {
    return recordset.map(row => {
        const cleanRow = {};
        for (let key in row) {
            cleanRow[key] = typeof row[key] === 'string' ? row[key].trim() : row[key];
        }
        return cleanRow;
    });
};

const getProducts = async (req, res) => {
    const isAll = req.query.all === 'true';
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 10;
    const search = req.query.search || '';
    const category = req.query.category || 'All';
    const size = req.query.size || 'All';
    const offset = (page - 1) * limit;

    try {
        const request = new sql.Request();
        request.input('search', sql.VarChar, `%${search}%`);

        const globalCountsResult = await request.query(`
            SELECT 
                COUNT(*) as Total,
                SUM(CASE WHEN ProductContinue = 'Yes' OR ProductContinue IS NULL THEN 1 ELSE 0 END) as Active,
                SUM(CASE WHEN ProductContinue = 'No' THEN 1 ELSE 0 END) as Inactive
            FROM tbl_ProductMaster
        `);
        const globalTotal = globalCountsResult.recordset[0].Total || 0;
        const globalActive = globalCountsResult.recordset[0].Active || 0;
        const globalInactive = globalCountsResult.recordset[0].Inactive || 0;

        let dataResult;
        let totalRecords = 0;

        let filterQuery = `(ProductName LIKE @search OR ModelNo LIKE @search OR Size LIKE @search)`;
        if (category !== 'All') {
            request.input('category', sql.VarChar, category);
            filterQuery += ` AND ProductName = @category`;
        }
        if (size !== 'All') {
            request.input('size', sql.VarChar, size);
            filterQuery += ` AND Size = @size`;
        }

        if (isAll) {
            dataResult = await request.query(`
                SELECT ProductID, ProductName, ModelNo, Size, Warranty 
                FROM tbl_ProductMaster 
                WHERE ProductContinue = 'Yes' OR ProductContinue IS NULL
                ORDER BY ProductName ASC, ModelNo ASC
            `);
            totalRecords = dataResult.recordset.length;
        } else {
            request.input('offset', sql.Int, offset);
            request.input('limit', sql.Int, limit);

            const countResult = await request.query(`
                SELECT COUNT(*) as total FROM tbl_ProductMaster 
                WHERE ${filterQuery}
            `);
            totalRecords = countResult.recordset[0].total;

            dataResult = await request.query(`
                SELECT * FROM tbl_ProductMaster 
                WHERE ${filterQuery}
                ORDER BY CASE WHEN (ProductContinue = 'Yes' OR ProductContinue IS NULL) THEN 0 ELSE 1 END, ProductID DESC
                OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
            `);
        }

        const cleanData = cleanRecordset(dataResult.recordset);

        if (cleanData.length > 0) {
            const validIds = cleanData.map(p => p.ProductID).filter(id => id != null && id !== '');
            if (validIds.length > 0) {
                const productIds = validIds.join(',');
                const partsRequest = new sql.Request();
                const partsResult = await partsRequest.query(`
                    SELECT ProPartID, ProductID, [Part], PartSpec, ImgPath 
                    FROM tbl_ProPart 
                    WHERE ProductID IN (${productIds})
                `);
                const allParts = partsResult.recordset;

                cleanData.forEach(product => {
                    product.parts = allParts.filter(p => p.ProductID == product.ProductID).map(p => ({
                        partId: p.ProPartID,
                        name: p.Part,
                        spec: p.PartSpec,
                        imagePath: p.ImgPath 
                    }));
                });
            } else {
                cleanData.forEach(product => product.parts = []);
            }
        }

        res.status(200).json({
            data: cleanData,
            total: totalRecords,
            globalTotal, 
            globalActive,
            globalInactive,
            page: isAll ? 1 : page,
            totalPages: isAll ? 1 : Math.ceil(totalRecords / limit)
        });
    } catch (error) {
        console.error('❌ Error fetching products:', error);
        res.status(500).json({ message: 'Error fetching products', error: error.message });
    }
};

const createProduct = async (req, res) => {
    const {
        productName, modelNo, softwareLink, size, specification,
        warranty, installationIncluded, productContinue, openingStocks, openingDate, parts
    } = req.body;

    if (!productName || !modelNo || !size) {
        return res.status(400).json({ message: 'Validation Failed: Product Name, Model No, and Size are required.' });
    }

    const transaction = new sql.Transaction();
    try {
        await transaction.begin();
        const request = new sql.Request(transaction);

        // 🚀 FIXED: Removed 'CreatedDate' and 'GETDATE()' so it doesn't crash on invalid column!
        const insertResult = await request.query`
            INSERT INTO tbl_ProductMaster 
            (ProductName, ModelNo, SoftwareLink, Size, Specification, Warranty, InstallationIncluded, ProductContinue, OpeningStocks, OpeningDate)
            OUTPUT INSERTED.ProductID
            VALUES 
            (${productName}, ${modelNo}, ${softwareLink || ''}, ${size}, ${specification || ''}, ${warranty || ''}, ${installationIncluded || 'Yes'}, ${productContinue || 'Yes'}, ${parseInt(openingStocks) || 0}, ${openingDate || null})
        `;

        const newProductId = parseInt(insertResult.recordset[0].ProductID, 10);

        if (parts && Array.isArray(parts) && parts.length > 0) {
            for (let part of parts) {
                const partRequest = new sql.Request(transaction);
                partRequest.input('productId', sql.Int, newProductId);
                partRequest.input('part', sql.NVarChar(255), part.name || '');
                partRequest.input('partSpec', sql.NVarChar(sql.MAX), part.spec || '');
                partRequest.input('imgPath', sql.NVarChar(500), part.imagePath || '');
                await partRequest.query(`
                    INSERT INTO tbl_ProPart (ProductID, [Part], PartSpec, ImgPath)
                    VALUES (@productId, @part, @partSpec, @imgPath)
                `);
            }
        }

        await transaction.commit();
        apiCache.del('productList');
        res.status(201).json({ success: true, message: 'Product created successfully', productId: newProductId });
    } catch (error) {
        await transaction.rollback();
        console.error('❌ Error saving product:', error);
        res.status(500).json({ message: 'Error saving product', error: error.message });
    }
};

const updateProduct = async (req, res) => {
    const { id } = req.params;
    const productId = parseInt(id, 10);
    const {
        productName, modelNo, softwareLink, size, specification,
        warranty, installationIncluded, productContinue, openingStocks, openingDate, parts
    } = req.body;

    const transaction = new sql.Transaction();
    try {
        await transaction.begin();
        const request = new sql.Request(transaction);

        await request.query`
            UPDATE tbl_ProductMaster 
            SET 
                ProductName = ${productName}, 
                ModelNo = ${modelNo}, 
                SoftwareLink = ${softwareLink || ''}, 
                Size = ${size}, 
                Specification = ${specification || ''}, 
                Warranty = ${warranty || ''}, 
                InstallationIncluded = ${installationIncluded || 'Yes'}, 
                ProductContinue = ${productContinue || 'Yes'}, 
                OpeningStocks = ${parseInt(openingStocks) || 0}, 
                OpeningDate = ${openingDate || null}
            WHERE ProductID = ${productId}
        `;

        const deleteRequest = new sql.Request(transaction);
        deleteRequest.input('id', sql.Int, productId);
        await deleteRequest.query(`DELETE FROM tbl_ProPart WHERE ProductID = @id`);

        if (parts && Array.isArray(parts) && parts.length > 0) {
            for (let part of parts) {
                const partRequest = new sql.Request(transaction);
                partRequest.input('productId', sql.Int, productId);
                partRequest.input('part', sql.NVarChar(255), part.name || '');
                partRequest.input('partSpec', sql.NVarChar(sql.MAX), part.spec || '');
                partRequest.input('imgPath', sql.NVarChar(500), part.imagePath || '');
                await partRequest.query(`
                    INSERT INTO tbl_ProPart (ProductID, [Part], PartSpec, ImgPath)
                    VALUES (@productId, @part, @partSpec, @imgPath)
                `);
            }
        }

        await transaction.commit();
        apiCache.del('productList');
        res.status(200).json({ success: true, message: 'Product updated successfully' });
    } catch (error) {
        await transaction.rollback();
        console.error('❌ Error updating product:', error);
        res.status(500).json({ message: 'Error updating product', error: error.message });
    }
};

const deleteProduct = async (req, res) => {
    const { id } = req.params;
    const productId = parseInt(id, 10);
    const transaction = new sql.Transaction();
    try {
        await transaction.begin();
        
        const request = new sql.Request(transaction);
        request.input('id', sql.Int, productId);

        await request.query(`DELETE FROM tbl_ProPart WHERE ProductID = @id`);
        await request.query(`DELETE FROM tbl_ProductMaster WHERE ProductID = @id`);

        await transaction.commit();
        apiCache.del('productList');
        res.status(200).json({ success: true, message: 'Product deleted successfully' });
    } catch (error) {
        await transaction.rollback();
        console.error('❌ Error dropping product:', error);
        res.status(500).json({ message: 'Constraint conflict or error', error: error.message });
    }
};

const partImageStorage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, uploadDir),
    filename: (req, file, cb) => {
        const unique = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
        const ext = path.extname(file.originalname) || '.jpg';
        cb(null, `${unique}${ext}`);
    }
});
const partImageUpload = multer({
    storage: partImageStorage,
    limits: { fileSize: 10 * 1024 * 1024 }
});

const uploadPartImage = [
    partImageUpload.single('image'),
    (req, res) => {
        if (!req.file) {
            return res.status(400).json({ success: false, message: 'No file received' });
        }
        const imgPath = `/uploads/product/${req.file.filename}`;
        res.status(200).json({ success: true, imgPath });
    }
];

module.exports = { getProducts, createProduct, updateProduct, deleteProduct, uploadPartImage };