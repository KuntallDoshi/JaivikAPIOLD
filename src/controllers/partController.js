const { sql } = require('../config/db');

// Seed data generated from your parts.xlsx file
const seedData = [{"category":"Air Cooler Parts","name":"Belize Pump - 40 Ltr"},{"category":"Air Cooler Parts","name":"Capacitor 150"},{"category":"Air Cooler Parts","name":"Fan Blade 12\" VNP 50"},{"category":"Air Cooler Parts","name":"Fan Blade 16\" MGD 75/90"},{"category":"Air Cooler Parts","name":"Fan Blade 16\" VND 80/100"},{"category":"Air Cooler Parts","name":"Fan Blade 18\" MGC 130L"},{"category":"Air Cooler Parts","name":"Fan Blade 22\" MGC 130L/150"},{"category":"Air Cooler Parts","name":"Fan Blade Belize"},{"category":"Air Cooler Parts","name":"Honey pad Large (130) 130"},{"category":"Air Cooler Parts","name":"Honey pad Large (150) 150"},{"category":"Air Cooler Parts","name":"Honey pad Medium 75/80/90"},{"category":"Air Cooler Parts","name":"Honey pad Small 50/60"},{"category":"Air Cooler Parts","name":"Knob MG 75/90/130"},{"category":"Air Cooler Parts","name":"Knob Set VN 50/80/100"},{"category":"Air Cooler Parts","name":"Main Motor 130 MGC 130"},{"category":"Air Cooler Parts","name":"Main Motor 150 MGC 150"},{"category":"Air Cooler Parts","name":"Main Motor 50 VNP 50"},{"category":"Air Cooler Parts","name":"Main Motor 80 VND 80/100"},{"category":"Air Cooler Parts","name":"Main Motor 90 MGD 75/90"},{"category":"Air Cooler Parts","name":"Main Motor Belize 40 Ltr"},{"category":"Air Cooler Parts","name":"Main Motor Belize 75 Ltr"},{"category":"Air Cooler Parts","name":"Mains Cord Cable"},{"category":"Air Cooler Parts","name":"Push Switch MG 75/90/130"},{"category":"Air Cooler Parts","name":"Push Wheel"},{"category":"Air Cooler Parts","name":"Rotary Switch MG 75/90/130"},{"category":"Air Cooler Parts","name":"Rubber Bush - Cooler"},{"category":"Air Cooler Parts","name":"Submercible Pump MGC 130/150"},{"category":"Air Cooler Parts","name":"Submercible Pump MGD 75/90"},{"category":"Air Cooler Parts","name":"Submercible Pump VND 50/80/100"},{"category":"Air Cooler Parts","name":"Swing Motor"},{"category":"Air Cooler Parts","name":"Swing Patti / Louvers 130 MGC 130"},{"category":"Air Cooler Parts","name":"Swing Patti / Louvers 50 VNP 50"},{"category":"Air Cooler Parts","name":"Swing Patti / Louvers 80 VND 80/100"},{"category":"Air Cooler Parts","name":"Swing Patti / Louvers 90 MGD 90"},{"category":"Air Cooler Parts","name":"Tank 100 VND 100"},{"category":"Air Cooler Parts","name":"Tank 130 MGC 130"},{"category":"Air Cooler Parts","name":"Tank 50 VNP 50"},{"category":"Air Cooler Parts","name":"Tank 80 VND 80"},{"category":"Air Cooler Parts","name":"Tank 90 MGD 75/90"},{"category":"Air Cooler Parts","name":"Wheel Set MGC 130/150"},{"category":"Air Cooler Parts","name":"Wheel Set MGD 75/90"},{"category":"Air Cooler Parts","name":"Wheel Set VND 50/80/100"},{"category":"TV Parts","name":"Backlight 32 24/32"},{"category":"TV Parts","name":"Backlight 43 40/43"},{"category":"TV Parts","name":"Backlight 50/55 50/55"},{"category":"TV Parts","name":"LVDS Cable - Large 50/55"},{"category":"TV Parts","name":"LVDS Cable - Small 24/32/43"},{"category":"TV Parts","name":"Main Board 32"},{"category":"TV Parts","name":"Main Board 3222 - 1/8"},{"category":"TV Parts","name":"Main Board 3284"},{"category":"TV Parts","name":"Main Board 4384"},{"category":"TV Parts","name":"Main Board- MG24 24\""},{"category":"TV Parts","name":"Main Board - MG32B 32\" - Belize"},{"category":"TV Parts","name":"Main Board - MG32V 32\""},{"category":"TV Parts","name":"Main Board - MG39C 39\""},{"category":"TV Parts","name":"Main Board - MG43B 43\" - Belize"},{"category":"TV Parts","name":"Main Board - MG43V 43\""},{"category":"TV Parts","name":"Main Board - MG55C 50/55\""},{"category":"TV Parts","name":"Main Board - VN32N 32\" Neo"},{"category":"TV Parts","name":"Main Board - VN39C 39\" Cloud"},{"category":"TV Parts","name":"Main Board - VN43C 43\" Cloud"},{"category":"TV Parts","name":"Main Board - VN43N 43\" Neo"},{"category":"TV Parts","name":"Main Board - VN55C 49 / 55\" Cloud"},{"category":"TV Parts","name":"Main Board - VN55W 50\" / 55\" WebOs"},{"category":"TV Parts","name":"Main Board - VT32C 32\" Cloud"},{"category":"TV Parts","name": "Main Board - VT32G 32\" Google"},{"category":"TV Parts","name":"Main Board - VT32N 32\" Neo"},{"category":"TV Parts","name":"Main Board - VT43C 43\" Cloud"},{"category":"TV Parts","name":"Main Board - VT43G 43\" Google"},{"category":"TV Parts","name":"Main Board - VT43N 43\" Neo"},{"category":"TV Parts","name":"Main Board - VT55G 55\" Google"},{"category":"TV Parts","name":"Mains Cord Cable 24/32/43/50/55"},{"category":"TV Parts","name":"Panel -FHD 40\""},{"category":"TV Parts","name":"Panel -FHD 43\""},{"category":"TV Parts","name":"Panel -HD 24\""},{"category":"TV Parts","name":"Panel -HD 32\""},{"category":"TV Parts","name":"Remote - Google TV 32/43/55"},{"category":"TV Parts","name":"Remote -Smart 24/32/43"},{"category":"TV Parts","name":"Remote - Voice Command  32/43"},{"category":"TV Parts","name":"Remote - WebOS  50/55"},{"category":"TV Parts","name":"Speakers 10W X 2 24/32/43"},{"category":"TV Parts","name":"Speakers 10W X 2 50/55"},{"category":"TV Parts","name":"Speakers 12W X 2 55 GTV"},{"category":"TV Parts","name":"Switch Panel Micro - Large 50/55"},{"category":"TV Parts","name":"Switch Panel Micro - Small 24/32/43"},{"category":"TV Parts","name":"Table Top Stand - Big 50/55"},{"category":"TV Parts","name":"Table Top Stand - Small 24/32/43"},{"category":"TV Parts","name":"Tricon Board 32 32\""},{"category":"TV Parts","name":"Tricon Board 43 43\""},{"category":"TV Parts","name":"Tricon Board 50/55 50\"/55\""},{"category":"TV Parts","name":"Wall Mount Stand 24/32/43"},{"category":"TV Parts","name":"Wall Mount Stand  50/55"},{"category":"TV Parts","name":"Wall Mount Stand (Screw) 24/32/43"},{"category":"Washing Machine Parts","name":"Brake Assembly"},{"category":"Washing Machine Parts","name":"Break Assembly - 10.5 KG"},{"category":"Washing Machine Parts","name":"Buzzer"},{"category":"Washing Machine Parts","name":"Capacitor"},{"category":"Washing Machine Parts","name":"Capacitor - 10+5 MFD - (7/8/9 KG)"},{"category":"Washing Machine Parts","name":"Capacitor - 12+5 MFD - (10/10.5 KG)"},{"category":"Washing Machine Parts","name":"Capacitor - 14.5 MFD - 14.5 KG"},{"category":"Washing Machine Parts","name":"CONTROL PANEL"},{"category":"Washing Machine Parts","name":"Drain Rubber"},{"category":"Washing Machine Parts","name":"Drain Selected Switch - 7.5KG"},{"category":"Washing Machine Parts","name":"Drain Selected Switch - 8.5KG"},{"category":"Washing Machine Parts","name":"Drain Switch Cap"},{"category":"Washing Machine Parts","name":"Drain Switch Patti"},{"category":"Washing Machine Parts","name":"Drain water outlet pipe"},{"category":"Washing Machine Parts","name":"Filter"},{"category":"Washing Machine Parts","name":"Frame Top Assembly"},{"category":"Washing Machine Parts","name":"Frame Top Assembly 10.5 KG SATL"},{"category":"Washing Machine Parts","name":"Frame Top Assembly 8.0 KG"},{"category":"Washing Machine Parts","name":"Frame Top Assembly 9.0 KG"},{"category":"Washing Machine Parts","name":"Gearbox 7.2 KG"},{"category":"Washing Machine Parts","name":"Gearbox 8.2 KG"},{"category":"Washing Machine Parts","name":"Gear Box - 10.5KG"},{"category":"Washing Machine Parts","name":"Gear Box - 14 KG"},{"category":"Washing Machine Parts","name":"Gear Box - 7 KG"},{"category":"Washing Machine Parts","name":"Gear Box - (8/9/10/14 KG)"},{"category":"Washing Machine Parts","name":"Hydrolic Demper - 8.5KG"},{"category":"Washing Machine Parts","name":"Inlet Valve"},{"category":"Washing Machine Parts","name":"Knob"},{"category":"Washing Machine Parts","name":"Main Cord Cable"},{"category":"Washing Machine Parts","name":"OTB LOCK"},{"category":"Washing Machine Parts","name":"PCB Main Board 8 kg"},{"category":"Washing Machine Parts","name":"Pulsator - 10KG"},{"category":"Washing Machine Parts","name":"Pulsator - 7.5 KG"},{"category": "Washing Machine Parts","name":"Pulsetor - 10.5KG"},{"category":"Washing Machine Parts","name":"Pulsetor - 7 KG"},{"category":"Washing Machine Parts","name":"Pulsetor - (8/9 KG)"},{"category":"Washing Machine Parts","name":"Selected - 7.2 KG"},{"category":"Washing Machine Parts","name":"Selected Switch - ( 8 to 10.5 KG)"},{"category":"Washing Machine Parts","name":"Spin Door - Glass - 10.5KG"},{"category":"Washing Machine Parts","name":"Spin Door - Glass - 10KG"},{"category":"Washing Machine Parts","name":"Spin Door - Glass - 7.2 KG"},{"category":"Washing Machine Parts","name":"Spin Door - Glass - 8.5KG"},{"category":"Washing Machine Parts","name":"Spin Door - Plastic - 7.2KG"},{"category":"Washing Machine Parts","name":"Spin Motor - 70W - (9/10/10.5/14 KG)"},{"category":"Washing Machine Parts","name":"Spin Motor - 7.5KG - 45W"},{"category":"Washing Machine Parts","name":"Spin Motor - 8.5KG - 45W"},{"category":"Washing Machine Parts","name":"Spin Pully - All Models"},{"category":"Washing Machine Parts","name":"Spin side bush rubber"},{"category":"Washing Machine Parts","name":"Spin Side door cap - 10.5KG"},{"category":"Washing Machine Parts","name":"Spin Side Hydrolic - 10KG"},{"category":"Washing Machine Parts","name":"Spin Timer - 10.5KG"},{"category":"Washing Machine Parts","name":"Spin Timer - 7.5KG"},{"category":"Washing Machine Parts","name":"Spin Timer - 7 KG"},{"category":"Washing Machine Parts","name":"Spin Timer - 8.5 KG"},{"category":"Washing Machine Parts","name":"SPIN TUB PLASTIC"},{"category":"Washing Machine Parts","name":"Suspension Spring Assembly - 7.5KG"},{"category":"Washing Machine Parts","name":"Tub 10/10.5"},{"category":"Washing Machine Parts","name":"Tub 7/8/9"},{"category":"Washing Machine Parts","name":"V BELT - 640MM - 7.5KG"},{"category":"Washing Machine Parts","name":"V Belt - 692MM 10 KG"},{"category":"Washing Machine Parts","name":"V BELT - 700MM - 8.5KG"},{"category":"Washing Machine Parts","name":"V BELT - 728MM - 9 KG"},{"category":"Washing Machine Parts","name":"Wash Door - Glass - 10.5KG"},{"category":"Washing Machine Parts","name":"Wash Door - Glass 10KG"},{"category":"Washing Machine Parts","name":"Wash Door - Glass - 7.2 KG"},{"category":"Washing Machine Parts","name":"Wash Door - Glass - 8.5KG"},{"category":"Washing Machine Parts","name":"Wash Door - Plastic"},{"category":"Washing Machine Parts","name":"Wash Motor 10.5 KG SATL"},{"category":"Washing Machine Parts","name":"Wash Motor 7.2 KG SATL"},{"category":"Washing Machine Parts","name":"Wash Motor 8.0 KG FATL"},{"category":"Washing Machine Parts","name":"Wash Motor 8.0 KG SATL"},{"category":"Washing Machine Parts","name":"Wash Motor 9.0 KG SATL"},{"category":"Washing Machine Parts","name":"Wash Motor - 180W - (9 to 14 KG)"},{"category":"Washing Machine Parts","name":"Wash Motor - 7.5KG - 135W"},{"category":"Washing Machine Parts","name":"Wash Motor - 8.5KG - 135W"},{"category":"Washing Machine Parts","name":"Wash Pulley - 10.5 KG"},{"category":"Washing Machine Parts","name":"Wash Timer - 2 in 1 - 35 MNS (8/9/10/10.5/14)"},{"category":"Washing Machine Parts","name":"Wash Timer - 7 KG - 15 MNS"},{"category":"Washing Machine Parts","name":"Water Inlet Pipe"}];

const setupDatabase = async (req, res) => {
    try {
        await sql.query(`
            IF OBJECT_ID('tbl_Parts', 'U') IS NULL
            CREATE TABLE tbl_Parts (
                PartID INT IDENTITY(1,1) PRIMARY KEY,
                Category NVARCHAR(100),
                PartName NVARCHAR(255),
                StockCount INT DEFAULT 0
            )
        `);
        
        await sql.query(`
            IF OBJECT_ID('tbl_PartLogs', 'U') IS NULL
            CREATE TABLE tbl_PartLogs (
                LogID INT IDENTITY(1,1) PRIMARY KEY,
                PartID INT,
                Action NVARCHAR(50),
                Qty INT,
                LogDate DATETIME DEFAULT GETDATE(),
                Remarks NVARCHAR(MAX)
            )
        `);

        const check = await sql.query(`SELECT COUNT(*) as cnt FROM tbl_Parts`);
        if (check.recordset[0].cnt === 0) {
            for (let p of seedData) {
                await sql.query(`INSERT INTO tbl_Parts (Category, PartName, StockCount) VALUES ('${p.category}', '${p.name.replace(/'/g, "''")}', 0)`);
            }
            res.status(200).json({ success: true, message: "✅ Tables created and 172 parts seeded successfully!" });
        } else {
            res.status(200).json({ success: true, message: "✅ Tables already exist and are already populated." });
        }
    } catch (e) {
        res.status(500).json({ success: false, error: e.message });
    }
};

const getParts = async (req, res) => {
    try {
        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 20; 
        const offset = (page - 1) * limit;
        const search = req.query.search ? req.query.search.trim() : '';
        // 🚀 FIXED: Backend now accepts category dynamically for accurate pagination
        const category = req.query.category ? req.query.category.trim() : 'All';

        const request = new sql.Request();
        let baseQuery = `FROM tbl_Parts WHERE 1=1`;

        if (category && category !== 'All') {
            baseQuery += ` AND Category = @category`;
            request.input('category', sql.NVarChar, category);
        }

        if (search) {
            baseQuery += ` AND (PartName LIKE @search OR Category LIKE @search)`;
            request.input('search', sql.NVarChar, `%${search}%`);
        }

        const countResult = await request.query(`SELECT COUNT(*) as total ${baseQuery}`);
        const total = countResult.recordset[0].total;

        // Global metrics are collected unfiltered to keep the top dashboard boxes accurate!
        const stockResult = await sql.query(`SELECT ISNULL(SUM(StockCount), 0) as globalStock FROM tbl_Parts`);
        const globalStock = stockResult.recordset[0].globalStock;

        const outOfStockResult = await sql.query(`SELECT COUNT(*) as outOfStock FROM tbl_Parts WHERE StockCount = 0`);
        const globalOutOfStock = outOfStockResult.recordset[0].outOfStock;

        request.input('offset', sql.Int, offset);
        request.input('limit', sql.Int, limit);
        
        const dataResult = await request.query(`
            SELECT * ${baseQuery}
            ORDER BY Category, PartName
            OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
        `);

        res.status(200).json({
            success: true,
            data: dataResult.recordset,
            total: total,
            totalPages: Math.ceil(total / limit),
            currentPage: page,
            globalStock: globalStock,
            globalOutOfStock: globalOutOfStock
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

const updateStock = async (req, res) => {
    try {
        const { partId, action, qty, remarks } = req.body; 
        const parsedQty = parseInt(qty) || 1;
        const request = new sql.Request();
        
        request.input('partId', sql.Int, partId);
        request.input('qty', sql.Int, parsedQty);
        request.input('action', sql.NVarChar, action); 
        request.input('remarks', sql.NVarChar, remarks || '');

        if(action === 'ADD') {
            await request.query(`UPDATE tbl_Parts SET StockCount = StockCount + @qty WHERE PartID = @partId`);
        } else {
            await request.query(`UPDATE tbl_Parts SET StockCount = CASE WHEN StockCount - @qty < 0 THEN 0 ELSE StockCount - @qty END WHERE PartID = @partId`);
        }

        await request.query(`
            INSERT INTO tbl_PartLogs (PartID, Action, Qty, LogDate, Remarks)
            VALUES (@partId, @action, @qty, GETDATE(), @remarks)
        `);

        res.status(200).json({ success: true, message: 'Stock updated successfully' });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

const getPartLogs = async (req, res) => {
    try {
        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 20;
        const offset = (page - 1) * limit;

        const request = new sql.Request();
        const countResult = await request.query(`SELECT COUNT(*) as total FROM tbl_PartLogs`);
        const total = countResult.recordset[0].total;

        request.input('offset', sql.Int, offset);
        request.input('limit', sql.Int, limit);
        
        const result = await request.query(`
            SELECT l.*, p.PartName, p.Category 
            FROM tbl_PartLogs l
            JOIN tbl_Parts p ON l.PartID = p.PartID
            ORDER BY l.LogDate DESC
            OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
        `);

        res.status(200).json({
            success: true,
            data: result.recordset,
            total: total,
            totalPages: Math.ceil(total / limit),
            currentPage: page
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

module.exports = { getParts, updateStock, getPartLogs, setupDatabase };