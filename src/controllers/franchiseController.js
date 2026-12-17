const { sql } = require('../config/db');
const crypto = require('crypto');

const ALLOWED_PAGE_SIZES = new Set([10, 20, 50]);

// Keep this because the existing project already uses runtime-safe column creation.
// In a larger production deployment, these ALTER statements should ideally move to migrations.
const initNewColumns = async () => {
    try {
        await sql.query(`
            IF NOT EXISTS (SELECT * FROM sys.columns WHERE Name = N'BillingAddress' AND Object_ID = Object_ID(N'tbl_UserMaster')) ALTER TABLE tbl_UserMaster ADD BillingAddress NVARCHAR(MAX);
            IF NOT EXISTS (SELECT * FROM sys.columns WHERE Name = N'ActiveDate' AND Object_ID = Object_ID(N'tbl_UserMaster')) ALTER TABLE tbl_UserMaster ADD ActiveDate NVARCHAR(100);
            IF NOT EXISTS (SELECT * FROM sys.columns WHERE Name = N'Remarks' AND Object_ID = Object_ID(N'tbl_UserMaster')) ALTER TABLE tbl_UserMaster ADD Remarks NVARCHAR(MAX);
            IF NOT EXISTS (SELECT * FROM sys.columns WHERE Name = N'ReferencedBy' AND Object_ID = Object_ID(N'tbl_UserMaster')) ALTER TABLE tbl_UserMaster ADD ReferencedBy NVARCHAR(255);
            IF NOT EXISTS (SELECT * FROM sys.columns WHERE Name = N'AppointedBy' AND Object_ID = Object_ID(N'tbl_UserMaster')) ALTER TABLE tbl_UserMaster ADD AppointedBy NVARCHAR(255);
            IF NOT EXISTS (SELECT * FROM sys.columns WHERE Name = N'BankAcNo' AND Object_ID = Object_ID(N'tbl_UserMaster')) ALTER TABLE tbl_UserMaster ADD BankAcNo NVARCHAR(100);
            IF NOT EXISTS (SELECT * FROM sys.columns WHERE Name = N'BankIFSC' AND Object_ID = Object_ID(N'tbl_UserMaster')) ALTER TABLE tbl_UserMaster ADD BankIFSC NVARCHAR(50);
            IF NOT EXISTS (SELECT * FROM sys.columns WHERE Name = N'BankName' AND Object_ID = Object_ID(N'tbl_UserMaster')) ALTER TABLE tbl_UserMaster ADD BankName NVARCHAR(255);
            IF NOT EXISTS (SELECT * FROM sys.columns WHERE Name = N'BankBranch' AND Object_ID = Object_ID(N'tbl_UserMaster')) ALTER TABLE tbl_UserMaster ADD BankBranch NVARCHAR(255);
            IF NOT EXISTS (SELECT * FROM sys.columns WHERE Name = N'BankAccountType' AND Object_ID = Object_ID(N'tbl_UserMaster')) ALTER TABLE tbl_UserMaster ADD BankAccountType NVARCHAR(50) DEFAULT 'Saving';
            IF NOT EXISTS (SELECT * FROM sys.columns WHERE Name = N'ProductCategory' AND Object_ID = Object_ID(N'tbl_UserMaster')) ALTER TABLE tbl_UserMaster ADD ProductCategory NVARCHAR(MAX);
        `);
    } catch (error) {
        console.error('Column alter error:', error);
    }
};

setTimeout(initNewColumns, 3000);

const sanitizePage = (value) => {
    const parsed = Number.parseInt(value, 10);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : 1;
};

const sanitizeLimit = (value) => {
    const parsed = Number.parseInt(value, 10);
    return ALLOWED_PAGE_SIZES.has(parsed) ? parsed : 10;
};

const getLoggedInUserName = (req) => {
    const user = req.user || req.auth || {};
    return String(
        user.Name ||
        user.name ||
        user.UserName ||
        user.userName ||
        user.username ||
        user.fullName ||
        user.FullName ||
        user.displayName ||
        ''
    ).trim();
};

// Resolve the actual CRM login user name robustly.
// 1) Prefer a name already attached by auth middleware.
// 2) If JWT/auth middleware only provides a user id or email, fetch Name from tbl_UserMaster.
const resolveLoggedInUserName = async (req) => {
    const directName = getLoggedInUserName(req);
    if (directName) return directName;

    const user = req.user || req.auth || {};
    const rawUserId =
        user.UserID ??
        user.userId ??
        user.userID ??
        user.id ??
        user.uid ??
        user.sub;

    const userId = Number.parseInt(rawUserId, 10);
    if (Number.isInteger(userId) && userId > 0) {
        const request = new sql.Request();
        request.input('loggedInUserId', sql.Int, userId);

        const result = await request.query(`
            SELECT TOP 1 Name
            FROM tbl_UserMaster
            WHERE UserID = @loggedInUserId
        `);

        const dbName = String(result.recordset[0]?.Name || '').trim();
        if (dbName) return dbName;
    }

    const email = String(
        user.EmailID || user.email || user.Email || ''
    ).trim();

    if (email) {
        const request = new sql.Request();
        request.input('loggedInUserEmail', sql.NVarChar, email);

        const result = await request.query(`
            SELECT TOP 1 Name
            FROM tbl_UserMaster
            WHERE EmailID = @loggedInUserEmail
            ORDER BY UserID DESC
        `);

        const dbName = String(result.recordset[0]?.Name || '').trim();
        if (dbName) return dbName;
    }

    return '';
};

const franchiseSelectFields = `
    UserID,
    OrganisationName,
    Name,
    MobileNo,
    EmailID,
    IsActive,
    Address,
    BillingAddress,
    Pincode,
    PincodewsFran,
    Area_Village,
    Taluka_City,
    Territory,
    IsOutStationRateApply,
    ActiveDate,
    Remarks,
    ReferencedBy,
    AppointedBy,
    BankAcNo,
    BankIFSC,
    BankName,
    BankBranch,
    BankAccountType,
    ProductCategory,
    PanCard,
    AadharCard,
    Photo,
    CancelCheque,
    TdsCerti,
    GstCerti
`;

const getFranchises = async (req, res) => {
    try {
        const isAll = String(req.query.all || '').toLowerCase() === 'true';
        const page = sanitizePage(req.query.page);
        const limit = sanitizeLimit(req.query.limit);
        const search = String(req.query.search || '').trim();
        const offset = (page - 1) * limit;
        const loggedInUserName = await resolveLoggedInUserName(req);

        // IMPORTANT: only franchise users are returned from tbl_UserMaster.
        let whereClause = `WHERE UserType = 'Franchise'`;

        const request = new sql.Request();

        if (search) {
            whereClause += ` AND (
                OrganisationName LIKE @search OR
                Name LIKE @search OR
                MobileNo LIKE @search OR
                EmailID LIKE @search OR
                Pincode LIKE @search OR
                PincodewsFran LIKE @search OR
                ProductCategory LIKE @search
            )`;
            request.input('search', sql.NVarChar, `%${search}%`);
        }

        if (isAll) {
            const result = await request.query(`
                SELECT ${franchiseSelectFields}
                FROM tbl_UserMaster
                ${whereClause}
                ORDER BY
                    CASE WHEN IsActive = 'Yes' THEN 1 ELSE 2 END ASC,
                    OrganisationName ASC,
                    UserID DESC
            `);

            return res.status(200).json({
                success: true,
                loggedInUserName,
                data: result.recordset,
                total: result.recordset.length,
            });
        }

        const countResult = await request.query(`
            SELECT COUNT(*) AS total
            FROM tbl_UserMaster
            ${whereClause}
        `);
        const totalRecords = Number(countResult.recordset[0]?.total || 0);

        const recordsResult = await request.query(`
            SELECT ${franchiseSelectFields}
            FROM tbl_UserMaster
            ${whereClause}
            ORDER BY
                CASE WHEN IsActive = 'Yes' THEN 1 ELSE 2 END ASC,
                UserID DESC
            OFFSET ${offset} ROWS FETCH NEXT ${limit} ROWS ONLY
        `);

        return res.status(200).json({
            success: true,
            loggedInUserName,
            total: totalRecords,
            page,
            limit,
            totalPages: Math.max(1, Math.ceil(totalRecords / limit)),
            data: recordsResult.recordset,
        });
    } catch (error) {
        console.error('❌ Error fetching franchises:', error);
        return res.status(500).json({
            success: false,
            message: 'Error fetching franchises',
            error: error.message,
        });
    }
};

const saveFranchise = async (req, res) => {
    const {
        id,
        orgName,
        contactName,
        mobileNo,
        email,
        address,
        billingAddress,
        pincode,
        workPincode,
        area,
        city,
        password,
        territory,
        outStationKm,
        isActive,
        activeDate,
        remarks,
        referencedBy,
        appointedBy,
        bankAcNo,
        bankIFSC,
        bankName,
        bankBranch,
        bankAccountType,
        productCategory,
    } = req.body;

    try {
        const safeId = Number.parseInt(id, 10);
        const safeOrgName = String(orgName || '').trim();
        const safeContactName = String(contactName || '').trim();
        const safeMobileNo = String(mobileNo || '').trim();
        const safeEmail = String(email || '').trim();
        const safeAddress = String(address || '').trim();
        const safeBilling = String(billingAddress || '').trim();
        const safePincode = String(pincode || '').trim();
        const safeWorkPincode = String(workPincode || '').trim();
        const safeArea = String(area || '').trim();
        const safeCity = String(city || '').trim();
        const safeTerritory = String(territory || '').trim();
        const safeActiveDate = String(activeDate || '').trim();
        const safeRemarks = String(remarks || '').trim();
        const safeOutStation = outStationKm === 'Yes' ? 'Yes' : 'No';
        const safeIsActive = isActive === 'No' ? 'No' : 'Yes';

        const safeReferencedBy = String(referencedBy || '').trim();
        const loggedInUserName = await resolveLoggedInUserName(req);
        const safeAppointedBy = String(
            appointedBy || loggedInUserName || ''
        ).trim();

        const safeBankAcNo = String(bankAcNo || '').trim();
        const safeBankIFSC = String(bankIFSC || '').trim().toUpperCase();
        const safeBankName = String(bankName || '').trim();
        const safeBankBranch = String(bankBranch || '').trim();
        const safeBankAccountType = ['Saving', 'Current'].includes(bankAccountType)
            ? bankAccountType
            : 'Saving';
        const safeProductCategory = String(productCategory || '').trim();

        if (!safeOrgName || !safeContactName || !safeMobileNo) {
            return res.status(400).json({
                success: false,
                message: 'Organisation name, contact name and mobile number are required',
            });
        }

        if (Number.isInteger(safeId) && safeId > 0) {
            const request = new sql.Request();
            request.input('id', sql.Int, safeId);
            request.input('orgName', sql.NVarChar, safeOrgName);
            request.input('contactName', sql.NVarChar, safeContactName);
            request.input('mobileNo', sql.NVarChar, safeMobileNo);
            request.input('email', sql.NVarChar, safeEmail);
            request.input('address', sql.NVarChar(sql.MAX), safeAddress);
            request.input('billingAddress', sql.NVarChar(sql.MAX), safeBilling);
            request.input('pincode', sql.NVarChar, safePincode);
            request.input('workPincode', sql.NVarChar, safeWorkPincode);
            request.input('area', sql.NVarChar, safeArea);
            request.input('city', sql.NVarChar, safeCity);
            request.input('territory', sql.NVarChar(sql.MAX), safeTerritory);
            request.input('outStationKm', sql.NVarChar, safeOutStation);
            request.input('isActive', sql.NVarChar, safeIsActive);
            request.input('activeDate', sql.NVarChar, safeActiveDate);
            request.input('remarks', sql.NVarChar(sql.MAX), safeRemarks);
            request.input('referencedBy', sql.NVarChar, safeReferencedBy);
            request.input('appointedBy', sql.NVarChar, safeAppointedBy);
            request.input('bankAcNo', sql.NVarChar, safeBankAcNo);
            request.input('bankIFSC', sql.NVarChar, safeBankIFSC);
            request.input('bankName', sql.NVarChar, safeBankName);
            request.input('bankBranch', sql.NVarChar, safeBankBranch);
            request.input('bankAccountType', sql.NVarChar, safeBankAccountType);
            request.input('productCategory', sql.NVarChar(sql.MAX), safeProductCategory);

            let passwordSql = '';
            if (password && String(password).trim()) {
                const hashedPassword = crypto
                    .createHash('md5')
                    .update(String(password).trim(), 'utf16le')
                    .digest('base64');
                request.input('password', sql.NVarChar, hashedPassword);
                passwordSql = ', Password = @password';
            }

            const result = await request.query(`
                UPDATE tbl_UserMaster
                SET
                    OrganisationName = @orgName,
                    Name = @contactName,
                    MobileNo = @mobileNo,
                    EmailID = @email,
                    Address = @address,
                    BillingAddress = @billingAddress,
                    Pincode = @pincode,
                    PincodewsFran = @workPincode,
                    Area_Village = @area,
                    Taluka_City = @city,
                    Territory = @territory,
                    IsOutStationRateApply = @outStationKm,
                    IsActive = @isActive,
                    ActiveDate = @activeDate,
                    Remarks = @remarks,
                    ReferencedBy = @referencedBy,
                    AppointedBy = @appointedBy,
                    BankAcNo = @bankAcNo,
                    BankIFSC = @bankIFSC,
                    BankName = @bankName,
                    BankBranch = @bankBranch,
                    BankAccountType = @bankAccountType,
                    ProductCategory = @productCategory
                    ${passwordSql}
                WHERE UserID = @id AND UserType = 'Franchise'
            `);

            if (!result.rowsAffected?.[0]) {
                return res.status(404).json({
                    success: false,
                    message: 'Franchise not found',
                });
            }

            return res.status(200).json({
                success: true,
                message: 'Franchise updated successfully',
            });
        }

        if (!password || !String(password).trim()) {
            return res.status(400).json({
                success: false,
                message: 'Password is required for new franchises',
            });
        }

        const hashedPassword = crypto
            .createHash('md5')
            .update(String(password).trim(), 'utf16le')
            .digest('base64');

        const request = new sql.Request();
        request.input('orgName', sql.NVarChar, safeOrgName);
        request.input('contactName', sql.NVarChar, safeContactName);
        request.input('mobileNo', sql.NVarChar, safeMobileNo);
        request.input('email', sql.NVarChar, safeEmail);
        request.input('address', sql.NVarChar(sql.MAX), safeAddress);
        request.input('billingAddress', sql.NVarChar(sql.MAX), safeBilling);
        request.input('pincode', sql.NVarChar, safePincode);
        request.input('workPincode', sql.NVarChar, safeWorkPincode);
        request.input('area', sql.NVarChar, safeArea);
        request.input('city', sql.NVarChar, safeCity);
        request.input('password', sql.NVarChar, hashedPassword);
        request.input('territory', sql.NVarChar(sql.MAX), safeTerritory);
        request.input('outStationKm', sql.NVarChar, safeOutStation);
        request.input('isActive', sql.NVarChar, safeIsActive);
        request.input('activeDate', sql.NVarChar, safeActiveDate);
        request.input('remarks', sql.NVarChar(sql.MAX), safeRemarks);
        request.input('referencedBy', sql.NVarChar, safeReferencedBy);
        request.input('appointedBy', sql.NVarChar, safeAppointedBy);
        request.input('bankAcNo', sql.NVarChar, safeBankAcNo);
        request.input('bankIFSC', sql.NVarChar, safeBankIFSC);
        request.input('bankName', sql.NVarChar, safeBankName);
        request.input('bankBranch', sql.NVarChar, safeBankBranch);
        request.input('bankAccountType', sql.NVarChar, safeBankAccountType);
        request.input('productCategory', sql.NVarChar(sql.MAX), safeProductCategory);

        await request.query(`
            INSERT INTO tbl_UserMaster (
                OrganisationName,
                Name,
                MobileNo,
                EmailID,
                Address,
                BillingAddress,
                Pincode,
                PincodewsFran,
                Area_Village,
                Taluka_City,
                Password,
                Territory,
                IsOutStationRateApply,
                IsActive,
                ActiveDate,
                Remarks,
                UserType,
                IsAdmin,
                ReferencedBy,
                AppointedBy,
                BankAcNo,
                BankIFSC,
                BankName,
                BankBranch,
                BankAccountType,
                ProductCategory
            ) VALUES (
                @orgName,
                @contactName,
                @mobileNo,
                @email,
                @address,
                @billingAddress,
                @pincode,
                @workPincode,
                @area,
                @city,
                @password,
                @territory,
                @outStationKm,
                @isActive,
                @activeDate,
                @remarks,
                'Franchise',
                'No',
                @referencedBy,
                @appointedBy,
                @bankAcNo,
                @bankIFSC,
                @bankName,
                @bankBranch,
                @bankAccountType,
                @productCategory
            )
        `);

        return res.status(201).json({
            success: true,
            message: 'Franchise created successfully',
        });
    } catch (error) {
        console.error('❌ Error saving franchise:', error);
        return res.status(500).json({
            success: false,
            message: 'Error saving franchise',
            error: error.message,
        });
    }
};

// Existing ticket endpoint preserved.
const getFranchiseTickets = async (req, res) => {
    try {
        const page = sanitizePage(req.query.page);
        const limit = sanitizeLimit(req.query.limit);
        const search = String(req.query.search || '').trim();
        const offset = (page - 1) * limit;
        const statuses = req.query.statuses
            ? String(req.query.statuses)
                .split(',')
                .map((item) => item.trim())
                .filter(Boolean)
            : [];

        let queryConditions = `WHERE CallType = 'Repairs'`;
        const request = new sql.Request();

        if (search) {
            queryConditions += ` AND (TicketNo LIKE @search OR ClientName LIKE @search OR Mobile LIKE @search OR ModelNo LIKE @search)`;
            request.input('search', sql.NVarChar, `%${search}%`);
        }

        if (statuses.length > 0) {
            const statusParams = statuses.map((_, index) => `@status_${index}`);
            statuses.forEach((status, index) => {
                request.input(`status_${index}`, sql.NVarChar, status);
            });
            queryConditions += ` AND TicketStatus IN (${statusParams.join(',')})`;
        }

        const countResult = await request.query(`
            SELECT COUNT(*) AS total
            FROM tbl_TicketMaster
            ${queryConditions}
        `);
        const totalRecords = Number(countResult.recordset[0]?.total || 0);

        const recordsResult = await request.query(`
            SELECT TicketID, TicketNo, TicketDate, ClientName, Mobile, TicketStatus, Category, ModelNo, SerialNo, Address, Pincode
            FROM tbl_TicketMaster
            ${queryConditions}
            ORDER BY CASE
                WHEN TicketStatus LIKE '%Part%Pending%' OR TicketStatus = 'Ticket Close Part Pending' THEN 1
                WHEN LOWER(TicketStatus) = 'report pending' THEN 2
                WHEN LOWER(TicketStatus) = 'part send' THEN 3
                WHEN LOWER(TicketStatus) LIKE '%product%call%back%' THEN 4
                WHEN LOWER(TicketStatus) = 'advance replacement' THEN 5
                WHEN LOWER(TicketStatus) = 'outward from ho' THEN 6
                WHEN LOWER(TicketStatus) = 'inward at ho' THEN 7
                WHEN LOWER(TicketStatus) = 'ticket close' THEN 8
                ELSE 9
            END ASC, TicketID DESC
            OFFSET ${offset} ROWS FETCH NEXT ${limit} ROWS ONLY
        `);

        return res.status(200).json({
            success: true,
            total: totalRecords,
            page,
            limit,
            totalPages: Math.max(1, Math.ceil(totalRecords / limit)),
            data: recordsResult.recordset,
        });
    } catch (error) {
        console.error('❌ Error fetching franchise tickets:', error);
        return res.status(500).json({
            success: false,
            message: 'Server error handling tickets query',
            error: error.message,
        });
    }
};

module.exports = {
    getFranchises,
    saveFranchise,
    getFranchiseTickets,
};
