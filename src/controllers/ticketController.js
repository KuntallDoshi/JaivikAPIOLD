const { uploadDirectory } = require('../config/uploadStorage');
const { sql } = require('../config/db');
const fs = require('fs');
const path = require('path');

const cleanRecordset = (recordset) => {
    return recordset.map(row => {
        const cleanRow = {};
        for (let key in row) {
            cleanRow[key] = typeof row[key] === 'string' ? row[key].trim() : row[key];
        }
        return cleanRow;
    });
};

const getFileExtension = (base64Str, fileName) => {
    if (fileName) {
        const ext = path.extname(fileName).toLowerCase();
        if (['.pdf', '.png', '.jpeg', '.jpg', '.mp4'].includes(ext)) return ext;
    }
    if (base64Str && base64Str.startsWith('JVBERi0')) return '.pdf'; 
    if (base64Str && base64Str.startsWith('iVBORw0KGgo')) return '.png'; 
    if (base64Str && base64Str.startsWith('AAAAIGZ0eXB')) return '.mp4'; // basic mp4 check
    return '.jpg'; 
};



let _ticketHistoryTablePromise = null;

const ensureTicketStatusHistoryTable = async () => {
    if (_ticketHistoryTablePromise) return _ticketHistoryTablePromise;

    _ticketHistoryTablePromise = sql.query(`
        IF OBJECT_ID(N'dbo.tbl_TicketStatusHistory', N'U') IS NULL
        BEGIN
            CREATE TABLE dbo.tbl_TicketStatusHistory (
                TicketHistoryID INT IDENTITY(1,1) PRIMARY KEY,
                TicketID INT NOT NULL,
                TicketStatus NVARCHAR(150) NOT NULL,
                Remarks NVARCHAR(MAX) NULL,
                ChangedDate DATETIME NOT NULL CONSTRAINT DF_tbl_TicketStatusHistory_ChangedDate DEFAULT GETDATE(),
                ChangedByUserID INT NULL
            );

            CREATE INDEX IX_tbl_TicketStatusHistory_TicketID_ChangedDate
            ON dbo.tbl_TicketStatusHistory (TicketID, ChangedDate);
        END
    `)
        .then(() => true)
        .catch((error) => {
            _ticketHistoryTablePromise = null;
            console.warn(
                '⚠️ Ticket history table is unavailable. Ticket save will continue without history tracking:',
                error.message,
            );
            return false;
        });

    return _ticketHistoryTablePromise;
};

const combineRemarks = (...values) => values
    .map((value) => String(value || '').trim())
    .filter(Boolean)
    .join(' | ');


// Complaint Ticket List canonical status names and legacy aliases.
// This keeps old database rows visible under the new requested tabs.
const STATUS_ALIASES = {
    'report pending before allocation': [
        'Report Pending Before Allocation',
        'Report Pending',
    ],
    'required product callback': [
        'Required Product Callback',
        'Required Product Call Back',
    ],
};

const canonicalStatusLabel = (status) => {
    const clean = String(status || '').trim();
    const lower = clean.toLowerCase();

    if (lower === 'report pending') {
        return 'Report Pending Before Allocation';
    }

    if (lower === 'required product call back') {
        return 'Required Product Callback';
    }

    return clean || 'Generated';
};

const expandRequestedStatuses = (requestedStatuses) => {
    const expanded = [];

    requestedStatuses.forEach((status) => {
        const clean = String(status || '').trim();
        if (!clean) return;

        const aliases = STATUS_ALIASES[clean.toLowerCase()];

        if (Array.isArray(aliases) && aliases.length > 0) {
            expanded.push(...aliases);
        } else {
            expanded.push(clean);
        }
    });

    return [...new Set(expanded)];
};


const normalizePublicTicketCallType = (value) => {
    const clean = String(value || '').trim().toLowerCase();

    if (clean === 'installation' || clean === 'warranty') {
        return 'installation';
    }

    return 'complaint';
};

const findExistingOpenTicket = async ({
    mobileNo,
    serialNo,
    callType,
}) => {
    const cleanMobile = String(mobileNo || '').trim();
    const cleanSerial = String(serialNo || '').trim();
    const callTypeGroup = normalizePublicTicketCallType(callType);

    if (!cleanMobile && !cleanSerial) {
        return null;
    }

    const request = new sql.Request();

    request.input('mobileNo', sql.NVarChar, cleanMobile);
    request.input('serialNo', sql.NVarChar, cleanSerial);

    const callTypeCondition = callTypeGroup === 'installation'
        ? `
            LOWER(LTRIM(RTRIM(ISNULL(tm.CallType, ''))))
            IN ('installation', 'warranty')
          `
        : `
            LOWER(LTRIM(RTRIM(ISNULL(tm.CallType, ''))))
            IN ('repairs', 'repair', 'complaint')
          `;

    // Serial number is the primary product identity. It allows one customer
    // to create tickets for different registered products using the same
    // mobile number. Mobile is used as a safe fallback when serial is absent.
    const productIdentityCondition = cleanSerial
        ? `
            LOWER(LTRIM(RTRIM(ISNULL(tm.SerialNo, ''))))
            = LOWER(LTRIM(RTRIM(@serialNo)))
          `
        : `
            LTRIM(RTRIM(ISNULL(tm.Mobile, '')))
            = LTRIM(RTRIM(@mobileNo))
          `;

    const result = await request.query(`
        SELECT TOP 1
            tm.TicketID,
            tm.TicketNo,
            tm.TicketDate,
            tm.CreatedDate,
            tm.CallType,
            tm.TicketStatus,
            tm.ClientName,
            tm.Mobile,
            tm.Category,
            tm.ModelNo,
            tm.SerialNo,
            tm.PurchaseDate,
            tm.Address,
            tm.Pincode,
            tm.FranchiseID
        FROM tbl_TicketMaster tm
        WHERE ${callTypeCondition}
          AND ${productIdentityCondition}
          AND LOWER(LTRIM(RTRIM(ISNULL(tm.TicketStatus, 'Generated'))))
              NOT IN ('ticket close', 'call close')
        ORDER BY
            COALESCE(tm.CreatedDate, tm.TicketDate) DESC,
            tm.TicketID DESC
    `);

    return result.recordset?.[0] || null;
};

const checkOpenPublicTicket = async (req, res) => {
    try {
        const mobileNo = req.query.mobileNo
            ? String(req.query.mobileNo).trim()
            : '';

        const serialNo = req.query.serialNo
            ? String(req.query.serialNo).trim()
            : '';

        const callType = req.query.callType
            ? String(req.query.callType).trim()
            : '';

        if (!mobileNo && !serialNo) {
            return res.status(400).json({
                success: false,
                message: 'Mobile number or serial number is required.',
            });
        }

        if (!callType) {
            return res.status(400).json({
                success: false,
                message: 'Call type is required.',
            });
        }

        const ticket = await findExistingOpenTicket({
            mobileNo,
            serialNo,
            callType,
        });

        if (!ticket) {
            return res.status(200).json({
                success: true,
                hasOpenTicket: false,
                data: null,
            });
        }

        return res.status(200).json({
            success: true,
            hasOpenTicket: true,
            data: cleanRecordset([ticket])[0],
        });
    } catch (error) {
        console.error('❌ Error checking open public ticket:', error);

        return res.status(500).json({
            success: false,
            message: 'Unable to check existing tickets.',
            error: error.message,
        });
    }
};



const getPublicTicketStatus = async (req, res) => {
    try {
        const mode =
            String(req.query.mode || 'ticket')
                .trim()
                .toLowerCase() === 'warranty'
                ? 'warranty'
                : 'ticket';

        const ticketNo = String(req.query.ticketNo || '').trim();
        const serialNo = String(req.query.serialNo || '').trim();
        const mobileNo = String(req.query.mobileNo || '')
            .replace(/\D/g, '')
            .slice(-10);

        if (
            mode === 'ticket' &&
            !ticketNo &&
            !mobileNo
        ) {
            return res.status(400).json({
                success: false,
                message:
                    'Ticket number or registered mobile number is required.',
            });
        }

        if (
            mode === 'warranty' &&
            !serialNo &&
            !mobileNo
        ) {
            return res.status(400).json({
                success: false,
                message:
                    'Serial number or registered mobile number is required.',
            });
        }

        if (mobileNo && mobileNo.length !== 10) {
            return res.status(400).json({
                success: false,
                message: 'Mobile number must contain 10 digits.',
            });
        }

        const request = new sql.Request();
        const conditions = [];

        if (ticketNo) {
            request.input(
                'ticketNo',
                sql.NVarChar(100),
                ticketNo,
            );

            conditions.push(`
                LOWER(LTRIM(RTRIM(ISNULL(tm.TicketNo, ''))))
                = LOWER(LTRIM(RTRIM(@ticketNo)))
            `);
        }

        if (serialNo) {
            request.input(
                'serialNo',
                sql.NVarChar(200),
                serialNo,
            );

            conditions.push(`
                LOWER(LTRIM(RTRIM(ISNULL(tm.SerialNo, ''))))
                = LOWER(LTRIM(RTRIM(@serialNo)))
            `);
        }

        if (mobileNo) {
            request.input(
                'mobileNo',
                sql.NVarChar(20),
                mobileNo,
            );

            conditions.push(`
                RIGHT(
                    REPLACE(
                        REPLACE(
                            REPLACE(
                                REPLACE(
                                    REPLACE(
                                        REPLACE(
                                            ISNULL(tm.Mobile, ''),
                                            ' ',
                                            ''
                                        ),
                                        '-',
                                        ''
                                    ),
                                    '+91',
                                    ''
                                ),
                                '(',
                                ''
                            ),
                            ')',
                            ''
                        ),
                        '.',
                        ''
                    ),
                    10
                ) = @mobileNo
            `);
        }

        const modeCondition = mode === 'warranty'
            ? `
                AND (
                    LOWER(LTRIM(RTRIM(ISNULL(tm.CallType, ''))))
                        IN ('warranty', 'installation')
                    OR LOWER(
                        LTRIM(
                            RTRIM(
                                ISNULL(tm.TicketStatus, '')
                            )
                        )
                    ) = 'registered'
                )
                AND LTRIM(RTRIM(ISNULL(tm.SerialNo, ''))) <> ''
              `
            : `
                AND LOWER(
                    LTRIM(
                        RTRIM(
                            ISNULL(tm.CallType, '')
                        )
                    )
                ) <> 'warranty'
              `;

        const result = await request.query(`
            SELECT TOP 50
                tm.TicketID,
                tm.TicketNo,
                tm.TicketDate,
                tm.CreatedDate,
                tm.CallType,
                tm.TicketStatus,
                tm.ClientName,
                tm.Mobile,
                tm.Category AS ProductCategory,
                tm.ModelNo,
                tm.SerialNo,
                tm.PurchaseDate,
                tm.FranchiseID,
                f.OrganisationName AS OrgName,
                f.Name AS FranchisePersonName,
                f.MobileNo AS FranchiseMobileNo,
                f.Taluka_City AS FranchiseCity
            FROM dbo.tbl_TicketMaster tm
            LEFT JOIN dbo.tbl_UserMaster f
                ON tm.FranchiseID = f.UserID
                AND f.UserType = 'Franchise'
            WHERE ${conditions.join(' AND ')}
            ${modeCondition}
            ORDER BY
                COALESCE(
                    tm.CreatedDate,
                    tm.TicketDate
                ) DESC,
                tm.TicketID DESC;
        `);

        const data = cleanRecordset(
            result.recordset || [],
        );

        return res.status(200).json({
            success: true,
            mode,
            total: data.length,
            data,
        });
    } catch (error) {
        console.error(
            '❌ Public ticket status check failed:',
            error,
        );

        return res.status(500).json({
            success: false,
            message:
                'Unable to fetch the current status. Please try again.',
            error: error.message,
        });
    }
};


const getTickets = async (req, res) => {
    try {
        const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
        const requestedLimit = parseInt(req.query.limit, 10) || 10;
        const limit = Math.max(1, Math.min(requestedLimit, 10000));
        const offset = (page - 1) * limit;

        const callType = req.query.callType ? String(req.query.callType).trim() : '';
        const search = req.query.search ? String(req.query.search).trim() : '';
        const status = req.query.status ? String(req.query.status).trim() : 'All';
        const franchiseId = req.query.franchiseId ? String(req.query.franchiseId).trim() : 'All';
        const franchiseIds = req.query.franchiseIds ? String(req.query.franchiseIds).trim() : '';

        const ticketNo = req.query.ticketNo ? String(req.query.ticketNo).trim() : '';
        const mobileNo = req.query.mobileNo ? String(req.query.mobileNo).trim() : '';
        const modelNo = req.query.modelNo ? String(req.query.modelNo).trim() : '';
        const serialNo = req.query.serialNo ? String(req.query.serialNo).trim() : '';
        const category = req.query.category ? String(req.query.category).trim() : 'All';

        // NEW: date-wise filter in yyyy-MM-dd format.
        const fromDate = req.query.fromDate ? String(req.query.fromDate).trim() : '';
        const toDate = req.query.toDate ? String(req.query.toDate).trim() : '';

        const isValidDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value);

        if (fromDate && !isValidDate(fromDate)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid fromDate. Expected format: yyyy-MM-dd',
            });
        }

        if (toDate && !isValidDate(toDate)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid toDate. Expected format: yyyy-MM-dd',
            });
        }

        if (fromDate && toDate && new Date(fromDate) > new Date(toDate)) {
            return res.status(400).json({
                success: false,
                message: 'From date cannot be greater than To date.',
            });
        }

        let baseCondition = `WHERE 1=1`;
        const request = new sql.Request();

        if (callType && callType !== 'All') {
            if (callType.toLowerCase() === 'installation') {
                baseCondition += ` AND TRIM(tm.CallType) IN ('Installation', 'Warranty')`;
            } else {
                baseCondition += ` AND TRIM(tm.CallType) = @callType`;
                request.input('callType', sql.NVarChar, callType);
            }
        }

        const parsedFranchiseIds = franchiseIds
            ? franchiseIds
                .split(',')
                .map((value) => parseInt(value.trim(), 10))
                .filter((value) => Number.isInteger(value) && value > 0)
                .slice(0, 3)
            : [];

        if (parsedFranchiseIds.length > 0) {
            const franchiseParams = parsedFranchiseIds.map(
                (_, index) => `@franchiseMulti_${index}`,
            );

            parsedFranchiseIds.forEach((value, index) => {
                request.input(`franchiseMulti_${index}`, sql.Int, value);
            });

            baseCondition += ` AND tm.FranchiseID IN (${franchiseParams.join(', ')})`;
        } else if (
            franchiseId &&
            franchiseId !== 'All' &&
            franchiseId !== 'null' &&
            franchiseId !== '0'
        ) {
            const parsedFranchiseId = parseInt(franchiseId, 10);

            if (!Number.isNaN(parsedFranchiseId)) {
                baseCondition += ` AND tm.FranchiseID = @franchiseId`;
                request.input('franchiseId', sql.Int, parsedFranchiseId);
            }
        }

        // NEW: TicketDate range filter.
        if (fromDate) {
            baseCondition += ` AND CAST(tm.TicketDate AS DATE) >= @fromDate`;
            request.input('fromDate', sql.Date, new Date(`${fromDate}T00:00:00`));
        }

        if (toDate) {
            baseCondition += ` AND CAST(tm.TicketDate AS DATE) <= @toDate`;
            request.input('toDate', sql.Date, new Date(`${toDate}T00:00:00`));
        }

        if (search) {
            const searchTerms = search
                .trim()
                .split(/\s+/)
                .filter(Boolean);

            searchTerms.forEach((term, index) => {
                baseCondition += `
                    AND (
                        tm.TicketNo LIKE @term${index}
                        OR tm.ClientName LIKE @term${index}
                        OR tm.Mobile LIKE @term${index}
                        OR tm.SerialNo LIKE @term${index}
                        OR tm.Category LIKE @term${index}
                    )
                `;
                request.input(`term${index}`, sql.NVarChar, `%${term}%`);
            });
        }

        if (ticketNo) {
            baseCondition += ` AND tm.TicketNo LIKE @ticketNo`;
            request.input('ticketNo', sql.NVarChar, `%${ticketNo}%`);
        }

        if (mobileNo) {
            baseCondition += ` AND tm.Mobile LIKE @mobileNo`;
            request.input('mobileNo', sql.NVarChar, `%${mobileNo}%`);
        }

        if (modelNo) {
            baseCondition += ` AND tm.ModelNo LIKE @modelNo`;
            request.input('modelNo', sql.NVarChar, `%${modelNo}%`);
        }

        if (serialNo) {
            baseCondition += ` AND tm.SerialNo LIKE @serialNo`;
            request.input('serialNo', sql.NVarChar, `%${serialNo}%`);
        }

        if (category && category !== 'All') {
            baseCondition += ` AND tm.Category = @category`;
            request.input('category', sql.VarChar, category);
        }

        // Status counts respect search, franchise and date filters,
        // but do not apply the selected status itself.
        const countsQuery = `
            SELECT
                ISNULL(TRIM(tm.TicketStatus), 'Generated') AS TicketStatus,
                COUNT(*) AS count
            FROM tbl_TicketMaster tm
            ${baseCondition}
            GROUP BY TRIM(tm.TicketStatus)
        `;

        const countsResult = await request.query(countsQuery);

        const statusCounts = { All: 0 };
        let totalAllCount = 0;

        countsResult.recordset.forEach((row) => {
            const rawStatus = row.TicketStatus
                ? String(row.TicketStatus).trim()
                : 'Generated';

            const count = Number(row.count || 0);
            const canonicalStatus = canonicalStatusLabel(rawStatus);

            // Preserve the raw key for old screens.
            statusCounts[rawStatus] =
                Number(statusCounts[rawStatus] || 0) + count;

            // Add a separate canonical alias only when the name is different.
            // This prevents normal statuses such as Generated from being double-counted.
            if (canonicalStatus.toLowerCase() !== rawStatus.toLowerCase()) {
                statusCounts[canonicalStatus] =
                    Number(statusCounts[canonicalStatus] || 0) + count;
            }

            totalAllCount += count;
        });

        statusCounts.All = totalAllCount;

        let finalCondition = baseCondition;

        // Multi-selection status support remains preserved.
        // Requested UI statuses are expanded to legacy DB aliases when needed.
        if (status && status !== 'All') {
            const requestedStatuses = status
                .split(',')
                .map((item) => item.trim())
                .filter(Boolean);

            const statusArray = expandRequestedStatuses(requestedStatuses);

            if (statusArray.length > 0) {
                const paramNames = statusArray.map(
                    (_, index) => `@statusFilter_${index}`,
                );

                statusArray.forEach((item, index) => {
                    request.input(
                        `statusFilter_${index}`,
                        sql.NVarChar,
                        item,
                    );
                });

                finalCondition += `
                    AND TRIM(tm.TicketStatus)
                    IN (${paramNames.join(', ')})
                `;
            }
        }

        const totalResult = await request.query(`
            SELECT COUNT(*) AS total
            FROM tbl_TicketMaster tm
            ${finalCondition}
        `);

        const totalRecords = Number(totalResult.recordset[0]?.total || 0);
        const totalPages = Math.max(1, Math.ceil(totalRecords / limit));

        request.input('offset', sql.Int, offset);
        request.input('limit', sql.Int, limit);

        // Complaint and Installation list screens pass a concrete callType.
        // Those screens must always show latest tickets first.
        // Other screens that use callType=All keep the old status-priority ordering.
        const useLatestFirstSort =
            callType &&
            callType.toLowerCase() !== 'all';

        const orderByClause = useLatestFirstSort
            ? `
                ORDER BY
                    COALESCE(tm.CreatedDate, tm.TicketDate) DESC,
                    tm.TicketID DESC
              `
            : `
                ORDER BY
                    CASE
                        WHEN LOWER(TRIM(tm.TicketStatus)) LIKE '%part send%' THEN 1
                        WHEN LOWER(TRIM(tm.TicketStatus)) LIKE '%part pending%'
                            OR LOWER(TRIM(tm.TicketStatus)) LIKE '%part required%' THEN 2
                        WHEN LOWER(TRIM(tm.TicketStatus)) LIKE '%report pending%' THEN 3
                        WHEN LOWER(TRIM(tm.TicketStatus)) LIKE '%product call back%' THEN 4
                        WHEN LOWER(TRIM(tm.TicketStatus)) LIKE '%advance replacement%' THEN 5
                        WHEN LOWER(TRIM(tm.TicketStatus)) LIKE '%outward from ho%'
                            OR LOWER(TRIM(tm.TicketStatus)) LIKE '%outward from h.o%' THEN 6
                        WHEN LOWER(TRIM(tm.TicketStatus)) LIKE '%inward at ho%'
                            OR LOWER(TRIM(tm.TicketStatus)) LIKE '%inward at h.o%' THEN 7
                        WHEN LOWER(TRIM(tm.TicketStatus)) LIKE '%ticket close%' THEN 8
                        ELSE 9
                    END ASC,
                    tm.TicketID DESC
              `;

        const recordsQuery = `
            SELECT
                tm.*,
                tm.Category AS ProductCategory,
                f.OrganisationName AS OrgName,
                f.Name AS FranchisePersonName,
                f.MobileNo AS FranchiseMobileNo
            FROM tbl_TicketMaster tm
            LEFT JOIN tbl_UserMaster f
                ON tm.FranchiseID = f.UserID
                AND f.UserType = 'Franchise'
            ${finalCondition}
            ${orderByClause}
            OFFSET @offset ROWS
            FETCH NEXT @limit ROWS ONLY
        `;

        const recordsResult = await request.query(recordsQuery);
        const cleanData = cleanRecordset(recordsResult.recordset);

        return res.status(200).json({
            success: true,
            data: cleanData,
            page,
            limit,
            total: totalRecords,
            totalPages,
            statusCounts,
            appliedFilters: {
                search,
                status,
                franchiseId,
                franchiseIds: parsedFranchiseIds,
                fromDate,
                toDate,
                callType,
            },
        });
    } catch (error) {
        console.error('❌ Error fetching tickets:', error);

        return res.status(500).json({
            success: false,
            message: 'Internal Server Error',
            error: error.message,
        });
    }
};

/**
 * NEW:
 * Searchable Franchise dropdown source for Ticket Status screen.
 */
const getTicketFranchises = async (req, res) => {
    try {
        const request = new sql.Request();

        const result = await request.query(`
            SELECT
                UserID,
                OrganisationName,
                Name,
                MobileNo,
                Taluka_City AS City,
                IsActive
            FROM tbl_UserMaster
            WHERE UserType = 'Franchise'
              AND LTRIM(RTRIM(ISNULL(IsActive, 'No'))) = 'Yes'
            ORDER BY
                OrganisationName ASC,
                Name ASC
        `);

        const data = cleanRecordset(result.recordset).map((row) => {
            const organisationName = row.OrganisationName || '';
            const contactName = row.Name || '';
            const mobileNo = row.MobileNo || '';

            return {
                UserID: row.UserID,
                OrganisationName: organisationName,
                Name: contactName,
                MobileNo: mobileNo,
                City: row.City || '',
                IsActive: row.IsActive,
                DisplayName:
                    organisationName ||
                    contactName ||
                    mobileNo ||
                    `Franchise #${row.UserID}`,
            };
        });

        return res.status(200).json({
            success: true,
            data,
            total: data.length,
        });
    } catch (error) {
        console.error('❌ Error fetching ticket franchises:', error);

        return res.status(500).json({
            success: false,
            message: 'Error fetching franchises',
            error: error.message,
        });
    }
};



const getTicketProducts = async (req, res) => {
    try {
        const request = new sql.Request();

        // IMPORTANT:
        // Product filter values now come from the real Product Master table,
        // not from previously created ticket categories.
        //
        // tbl_ProductMaster can contain multiple models for the same ProductName,
        // so GROUP BY returns one clean dropdown option per product name.
        const result = await request.query(`
            SELECT
                MIN(ProductID) AS ProductID,
                LTRIM(RTRIM(ProductName)) AS ProductName
            FROM tbl_ProductMaster
            WHERE ProductName IS NOT NULL
              AND LTRIM(RTRIM(ProductName)) <> ''
            GROUP BY LTRIM(RTRIM(ProductName))
            ORDER BY ProductName ASC
        `);

        const data = cleanRecordset(result.recordset)
            .map((row) => {
                const productName = String(row.ProductName || '').trim();

                return {
                    ProductID: row.ProductID,
                    ProductName: productName,
                    value: productName,
                    label: productName,
                };
            })
            .filter((item) => item.value);

        return res.status(200).json({
            success: true,
            source: 'tbl_ProductMaster',
            data,
            total: data.length,
        });
    } catch (error) {
        console.error('❌ Error fetching ticket products from tbl_ProductMaster:', error);

        return res.status(500).json({
            success: false,
            message: 'Error fetching ticket products',
            error: error.message,
        });
    }
};

const getTicketHistory = async (req, res) => {
    try {
        const ticketId = parseInt(req.params.id, 10);

        if (!Number.isInteger(ticketId) || ticketId <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Invalid ticket id.',
            });
        }

        const historyTableReady = await ensureTicketStatusHistoryTable();

        const request = new sql.Request();
        request.input('ticketId', sql.Int, ticketId);

        const ticketResult = await request.query(`
            SELECT TOP 1
                TicketID,
                TicketNo,
                TicketDate,
                CreatedDate,
                TicketStatus,
                Remarks,
                Remarks1,
                Remarks2,
                Remarks3
            FROM tbl_TicketMaster
            WHERE TicketID = @ticketId
        `);

        if (!ticketResult.recordset.length) {
            return res.status(404).json({
                success: false,
                message: 'Ticket not found.',
            });
        }

        let historyRows = [];

        if (historyTableReady) {
            const historyRequest = new sql.Request();
            historyRequest.input('ticketId', sql.Int, ticketId);

            const historyResult = await historyRequest.query(`
                SELECT
                    TicketHistoryID,
                    TicketID,
                    TicketStatus,
                    Remarks,
                    ChangedDate,
                    ChangedByUserID
                FROM tbl_TicketStatusHistory
                WHERE TicketID = @ticketId
                ORDER BY ChangedDate ASC, TicketHistoryID ASC
            `);

            historyRows = historyResult.recordset || [];
        }

        const ticket = ticketResult.recordset[0];
        const history = cleanRecordset(historyRows).map((row) => ({
            id: row.TicketHistoryID,
            ticketId: row.TicketID,
            status: row.TicketStatus,
            remarks: row.Remarks || '',
            changedDate: row.ChangedDate,
            changedByUserId: row.ChangedByUserID,
            source: 'history',
        }));

        const initialDate = ticket.CreatedDate || ticket.TicketDate || new Date();
        const initialEvent = {
            id: 0,
            ticketId,
            status: 'Generated',
            remarks: combineRemarks(ticket.Remarks) || 'Ticket generated.',
            changedDate: initialDate,
            changedByUserId: null,
            source: 'ticket',
        };

        const timeline = [initialEvent, ...history];
        const currentStatus = String(ticket.TicketStatus || 'Generated').trim();
        const hasCurrentStatus = timeline.some(
            (item) => String(item.status || '').trim().toLowerCase() === currentStatus.toLowerCase(),
        );

        if (!hasCurrentStatus) {
            timeline.push({
                id: -1,
                ticketId,
                status: currentStatus,
                remarks: combineRemarks(
                    ticket.Remarks,
                    ticket.Remarks1,
                    ticket.Remarks2,
                    ticket.Remarks3,
                ),
                changedDate: ticket.CreatedDate || ticket.TicketDate || new Date(),
                changedByUserId: null,
                source: 'current',
            });
        }

        timeline.sort((a, b) => new Date(a.changedDate) - new Date(b.changedDate));

        return res.status(200).json({
            success: true,
            data: timeline,
            ticketNo: ticket.TicketNo,
            currentStatus,
        });
    } catch (error) {
        console.error('❌ Error fetching ticket history:', error);
        return res.status(500).json({
            success: false,
            message: 'Error fetching ticket history',
            error: error.message,
        });
    }
};

const saveTicket = async (req, res) => {
    try {
        const id = req.body.id || req.body.ticketId;
        const safeCallType = req.body.callType ? String(req.body.callType).trim() : 'Repairs';
        const safeClient = req.body.clientName ? String(req.body.clientName).trim() : '';
        const safeMobile = req.body.mobileNo ? String(req.body.mobileNo).trim() : '';
        const safeAltMobile = req.body.altMobile ? String(req.body.altMobile).trim() : '';
        const safeEmail = req.body.email ? String(req.body.email).trim() : '';
        const safeAddress = req.body.address ? String(req.body.address).trim() : '';
        const safePincode = req.body.pincode ? String(req.body.pincode).trim() : '';
        const safeCategory = req.body.productCategory ? String(req.body.productCategory).trim() : '';
        const safeModelNo = req.body.modelNo ? String(req.body.modelNo).trim() : '';
        const safeSerialNo = req.body.serialNo ? String(req.body.serialNo).trim() : '';
        const safeDealerName = req.body.dealerName ? String(req.body.dealerName).trim() : '';
        const safeDealerMobile = req.body.dealerMobile ? String(req.body.dealerMobile).replace(/\D/g, '').slice(-10) : '';
        
        let sqlTicketDate = null;
        if (req.body.ticketDate) {
            const td = String(req.body.ticketDate).trim();
            if (/^\d{2}-\d{2}-\d{4}$/.test(td)) {
                const [dd, mm, yyyy] = td.split('-');
                sqlTicketDate = `${yyyy}-${mm}-${dd}`;
            } else {
                sqlTicketDate = td; 
            }
        } else {
            const now = new Date();
            sqlTicketDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
        }

        let sqlPurchaseDate = null;
        if (req.body.purchaseDate) {
            const pd = String(req.body.purchaseDate).trim();
            if (/^\d{2}-\d{2}-\d{4}$/.test(pd)) {
                const [dd, mm, yyyy] = pd.split('-');
                sqlPurchaseDate = `${yyyy}-${mm}-${dd}`;
            } else {
                sqlPurchaseDate = pd; 
            }
        }

        const safeRemarks = req.body.remarks ? String(req.body.remarks).trim() : '';
        const safeRemarks1 = req.body.remarks1 ? String(req.body.remarks1).trim() : '';
        const safeRemarks2 = req.body.remarks2 ? String(req.body.remarks2).trim() : '';
        const safeRemarks3 = req.body.remarks3 ? String(req.body.remarks3).trim() : '';
        const safeFranchiseId = req.body.franchiseId ? parseInt(req.body.franchiseId) : null;
        const safeStatus = req.body.ticketStatus ? String(req.body.ticketStatus).trim() : 'Generated';

        // New tickets cannot be created while the same registered product has
        // an open ticket in the same Complaint/Installation flow.
        //
        // Complaint closes with Ticket Close.
        // Installation closes with Call Close.
        //
        // Both close labels are treated as completed for legacy compatibility.
        if (!id) {
            const existingOpenTicket = await findExistingOpenTicket({
                mobileNo: safeMobile,
                serialNo: safeSerialNo,
                callType: safeCallType,
            });

            if (existingOpenTicket) {
                return res.status(409).json({
                    success: false,
                    code: 'OPEN_TICKET_EXISTS',
                    message:
                        'An open ticket already exists for this product. '
                        + 'Please wait until the existing ticket is closed.',
                    ticketNo: String(existingOpenTicket.TicketNo || '').trim(),
                    ticketStatus: String(
                        existingOpenTicket.TicketStatus || 'Generated',
                    ).trim(),
                    callType: String(existingOpenTicket.CallType || safeCallType).trim(),
                    data: cleanRecordset([existingOpenTicket])[0],
                });
            }
        }

        const changedByUserId = Number(req.user?.id || req.user?.userId || 0) || null;
        const historyTableReady = await ensureTicketStatusHistoryTable();

        const uploadDir = uploadDirectory;
        if (!fs.existsSync(uploadDir)) {
            fs.mkdirSync(uploadDir, { recursive: true });
        }

        let finalImagePath = req.body.imagePath ? String(req.body.imagePath).trim() : null;
        let finalImagePath2 = req.body.imagePath2 ? String(req.body.imagePath2).trim() : null;
        let finalImagePath3 = req.body.imagePath3 ? String(req.body.imagePath3).trim() : null;
        let finalImagePath4 = req.body.imagePath4 ? String(req.body.imagePath4).trim() : null;

        if (req.body.videoImageBase64) {
            const sizeInBytes = req.body.videoImageBase64.length * 0.75;
            if (sizeInBytes > 1048576) {
                return res.status(400).json({ success: false, message: 'Video file size must be under 1MB.' });
            }
        }

        if (req.body.billImageBase64) {
            const buffer = Buffer.from(req.body.billImageBase64, 'base64');
            const ext = getFileExtension(req.body.billImageBase64, req.body.billFileName);
            const filename = `bill_${Date.now()}${ext}`;
            fs.writeFileSync(path.join(uploadDir, filename), buffer);
            finalImagePath = `/uploads/${filename}`;
        }
        if (req.body.barcodeImageBase64) {
            const buffer = Buffer.from(req.body.barcodeImageBase64, 'base64');
            const ext = getFileExtension(req.body.barcodeImageBase64, req.body.barcodeFileName);
            const filename = `barcode_${Date.now()}${ext}`;
            fs.writeFileSync(path.join(uploadDir, filename), buffer);
            finalImagePath2 = `/uploads/${filename}`;
        }
        if (req.body.photo1ImageBase64) {
            const buffer = Buffer.from(req.body.photo1ImageBase64, 'base64');
            const ext = getFileExtension(req.body.photo1ImageBase64, req.body.photo1FileName);
            const filename = `photo1_${Date.now()}${ext}`;
            fs.writeFileSync(path.join(uploadDir, filename), buffer);
            finalImagePath3 = `/uploads/${filename}`;
        }
        if (req.body.videoImageBase64) {
            const buffer = Buffer.from(req.body.videoImageBase64, 'base64');
            const ext = getFileExtension(req.body.videoImageBase64, req.body.videoFileName) || '.mp4';
            const filename = `video_${Date.now()}${ext}`;
            fs.writeFileSync(path.join(uploadDir, filename), buffer);
            finalImagePath4 = `/uploads/${filename}`;
        }

        if (!id) {
            const result = await sql.query`SELECT TOP 1 TicketNo FROM tbl_TicketMaster WHERE TicketNo LIKE 'TKT%' AND LEN(TicketNo) < 10 ORDER BY TicketID DESC`;
            let nextNum = 11295;
            if (result.recordset && result.recordset.length > 0) {
                const parsedNum = parseInt(result.recordset[0].TicketNo.replace(/\D/g, ''), 10);
                if (!isNaN(parsedNum)) nextNum = parsedNum + 1;
            }
            const newTicketNo = `TKT${nextNum}`;

            const insertResult = await sql.query`
                INSERT INTO tbl_TicketMaster 
                (TicketNo, TicketDate, CallType, TicketStatus, ClientName, Mobile, AlternateMobile, EmailID, Address, Pincode, Category, ModelNo, SerialNo, PurchaseDate, DealerName, DealerMobile, Remarks, Remarks1, Remarks2, Remarks3, CreatedDate, ImagePath, ImagePath2, ImagePath3, ImagePath4, FranchiseID)
                OUTPUT INSERTED.TicketID
                VALUES (${newTicketNo}, ${sqlTicketDate}, ${safeCallType}, ${safeStatus}, ${safeClient}, ${safeMobile}, ${safeAltMobile}, ${safeEmail}, ${safeAddress}, ${safePincode}, ${safeCategory}, ${safeModelNo}, ${safeSerialNo}, ${sqlPurchaseDate}, ${safeDealerName}, ${safeDealerMobile}, ${safeRemarks}, ${safeRemarks1}, ${safeRemarks2}, ${safeRemarks3}, GETDATE(), ${finalImagePath}, ${finalImagePath2}, ${finalImagePath3}, ${finalImagePath4}, ${safeFranchiseId})
            `;

            const newTicketId = Number(insertResult.recordset?.[0]?.TicketID || 0);

            if (
                historyTableReady &&
                newTicketId > 0 &&
                String(safeStatus || 'Generated').trim().toLowerCase() !== 'generated'
            ) {
                const historyRequest = new sql.Request();
                historyRequest.input('ticketId', sql.Int, newTicketId);
                historyRequest.input('status', sql.NVarChar, safeStatus || 'Generated');
                historyRequest.input('remarks', sql.NVarChar(sql.MAX), combineRemarks(safeRemarks, safeRemarks1));
                historyRequest.input('changedByUserId', sql.Int, changedByUserId);
                await historyRequest.query(`
                    INSERT INTO tbl_TicketStatusHistory
                    (TicketID, TicketStatus, Remarks, ChangedDate, ChangedByUserID)
                    VALUES (@ticketId, @status, @remarks, GETDATE(), @changedByUserId)
                `);
            }

            return res.status(201).json({
                success: true,
                message: 'Ticket created',
                ticketNo: newTicketNo,
                ticketId: newTicketId,
            });
        } else {
            const ticketId = parseInt(id, 10);
            const previousRequest = new sql.Request();
            previousRequest.input('ticketId', sql.Int, ticketId);
            const previousResult = await previousRequest.query(`
                SELECT TOP 1 TicketStatus
                FROM tbl_TicketMaster
                WHERE TicketID = @ticketId
            `);
            const previousStatus = String(previousResult.recordset?.[0]?.TicketStatus || '').trim();

            await sql.query`
                UPDATE tbl_TicketMaster 
                SET TicketDate=${sqlTicketDate}, CallType=${safeCallType}, TicketStatus=${safeStatus}, ClientName=${safeClient}, Mobile=${safeMobile}, 
                    AlternateMobile=${safeAltMobile}, EmailID=${safeEmail}, Address=${safeAddress}, Pincode=${safePincode},
                    Category=${safeCategory}, ModelNo=${safeModelNo}, SerialNo=${safeSerialNo}, PurchaseDate=${sqlPurchaseDate},
                    DealerName=${safeDealerName}, DealerMobile=${safeDealerMobile},
                    Remarks=${safeRemarks}, Remarks1=${safeRemarks1}, Remarks2=${safeRemarks2}, Remarks3=${safeRemarks3}, 
                    ImagePath=${finalImagePath}, ImagePath2=${finalImagePath2}, ImagePath3=${finalImagePath3}, ImagePath4=${finalImagePath4}, FranchiseID=${safeFranchiseId}
                WHERE TicketID=${ticketId}
            `;

            if (
                historyTableReady &&
                previousStatus.toLowerCase() !== safeStatus.toLowerCase()
            ) {
                const historyRequest = new sql.Request();
                historyRequest.input('ticketId', sql.Int, ticketId);
                historyRequest.input('status', sql.NVarChar, safeStatus || 'Generated');
                historyRequest.input(
                    'remarks',
                    sql.NVarChar(sql.MAX),
                    combineRemarks(safeRemarks, safeRemarks1, safeRemarks2, safeRemarks3),
                );
                historyRequest.input('changedByUserId', sql.Int, changedByUserId);
                await historyRequest.query(`
                    INSERT INTO tbl_TicketStatusHistory
                    (TicketID, TicketStatus, Remarks, ChangedDate, ChangedByUserID)
                    VALUES (@ticketId, @status, @remarks, GETDATE(), @changedByUserId)
                `);
            }

            return res.status(200).json({ success: true, message: 'Ticket updated' });
        }
    } catch (error) {
        console.error('❌ SQL Error:', error);
        res.status(500).json({ success: false, message: 'Database Error', error: error.message });
    }
};

const fetchSerialNumberProxy = async (req, res) => {
    try {
        const serialToPass = req.body.serialNumber || req.body.modelNo || req.body.serialNo || '';
        const cleanSerial = serialToPass.trim();

        console.log(`🔍 Verifying Serial against Client API: ${cleanSerial}`);

        const response = await fetch('https://easmyvalidation.in/jaivik/newadmin/public/api/checkSerial', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Accept': 'application/json'
            },
            body: JSON.stringify({
                serialNumber: cleanSerial
            })
        });

        const data = await response.json();
        console.log(`✅ External API Response:`, data);
        
        res.status(200).json(data);

    } catch (error) {
        console.error('❌ External API Proxy Error:', error);
        res.status(500).json({ success: false, message: 'Failed to fetch from external API' });
    }
};

const getTicketByMobile = async (req, res) => {
    const { mobileNo } = req.params;
    try {
        const request = new sql.Request();
        request.input('mobile', sql.NVarChar, mobileNo);
        
        const query = `
            SELECT TOP 1 * FROM tbl_TicketMaster 
            WHERE Mobile = @mobile 
            ORDER BY TicketID DESC
        `;
        const result = await request.query(query);

        if (result.recordset.length > 0) {
            const record = result.recordset[0];
            const data = {
                clientName: record.ClientName ? record.ClientName.trim() : '',
                altMobile: record.AlternateMobile ? record.AlternateMobile.trim() : '',
                email: record.EmailID ? record.EmailID.trim() : '',
                address: record.Address ? record.Address.trim() : '',
                pincode: record.Pincode ? record.Pincode.trim() : '',
                productCategory: record.Category ? record.Category.trim() : '',
                modelNo: record.ModelNo ? record.ModelNo.trim() : '',
                serialNo: record.SerialNo ? record.SerialNo.trim() : '',
                purchaseDate: '' 
            };

            if (record.PurchaseDate) {
                const d = new Date(record.PurchaseDate);
                const dd = String(d.getDate()).padStart(2, '0');
                const mm = String(d.getMonth() + 1).padStart(2, '0');
                const yyyy = d.getFullYear();
                data.purchaseDate = `${dd}-${mm}-${yyyy}`;
            }

            res.status(200).json({ success: true, data: data });
        } else {
            res.status(404).json({ success: false, message: 'No records found for this mobile number.' });
        }
    } catch (error) {
        console.error('❌ Error fetching ticket by mobile:', error);
        res.status(500).json({ success: false, message: 'Server Error', error: error.message });
    }
};

const deleteTicket = async (req, res) => {
    const { id } = req.params;
    try {
        await sql.query`DELETE FROM tbl_TicketMaster WHERE TicketID = ${id}`;
        res.status(200).json({ success: true, message: 'Ticket deleted successfully' });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Error deleting ticket', error: error.message });
    }
};
const fetchWarrantyByMobile = async (req, res) => {
    try {
        const { mobileNo } = req.params;
        const request = new sql.Request();
        request.input('mobile', sql.VarChar, mobileNo);

        const result = await request.query(`
            SELECT TOP 1 
                ClientName AS clientName, 
                Mobile AS mobileNo, 
                AlternateMobile AS altMobile,
                EmailID AS email,
                Address AS address, 
                Pincode AS pincode, 
                SerialNo AS serialNo, 
                CONVERT(varchar, PurchaseDate, 23) AS purchaseDate, 
                Category AS productCategory, 
                ModelNo AS modelNo,
                DealerName AS dealerName,
                DealerMobile AS dealerMobile,
                ImagePath AS imagePath,     -- 🚀 Bill Image
                ImagePath2 AS imagePath2,   -- 🚀 Barcode Image
                ImagePath3 AS imagePath3,   -- 🚀 Photo 1
                ImagePath4 AS imagePath4    -- 🚀 Video
            FROM tbl_TicketMaster 
            WHERE Mobile = @mobile 
            ORDER BY TicketID DESC
        `);

        if (result.recordset.length > 0) {
            // Send the perfectly mapped data back to the Flutter App
            res.status(200).json({ success: true, data: result.recordset[0] });
        } else {
            res.status(404).json({ success: false, message: 'No registered warranty found for this mobile number.' });
        }
    } catch (error) {
        console.error("❌ Fetch by Mobile Error:", error);
        res.status(500).json({ success: false, error: error.message });
    }
};
module.exports = {
    getTickets,
    getTicketFranchises,
    getTicketProducts,
    getTicketHistory,
    checkOpenPublicTicket,
    getPublicTicketStatus,
    saveTicket,
    deleteTicket,
    fetchSerialNumberProxy,
    getTicketByMobile,
    fetchWarrantyByMobile,
};