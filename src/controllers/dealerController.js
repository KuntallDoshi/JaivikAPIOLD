const { sql } = require('../config/db');

let dealerTableCache = null;

const safeIdentifier = (value) => {
    const text = String(value || '').trim();

    if (!/^[A-Za-z0-9_]+$/.test(text)) {
        throw new Error(`Unsafe SQL identifier: ${text}`);
    }

    return `[${text}]`;
};

const cleanText = (value, maxLength = 250) => {
    const text = String(value ?? '').trim();
    return text.length > maxLength
        ? text.slice(0, maxLength)
        : text;
};

const cleanMobile = (value) =>
    String(value ?? '').replace(/\D/g, '').slice(-10);

const resolveDealerTable = async () => {
    if (dealerTableCache) return dealerTableCache;

    const preferredTableName =
        cleanText(process.env.DEALER_TABLE_NAME, 128);

    const request = new sql.Request();
    request.input(
        'preferredTableName',
        sql.NVarChar(128),
        preferredTableName || null,
    );

    const result = await request.query(`
        SELECT TOP 1
            s.name AS SchemaName,
            t.name AS TableName,
            MAX(CASE WHEN c.name = 'DealerID' THEN 1 ELSE 0 END)
                AS HasDealerID,
            MAX(CASE WHEN c.name = 'DealerName' THEN 1 ELSE 0 END)
                AS HasDealerName,
            MAX(CASE WHEN c.name = 'MobileNo' THEN 1 ELSE 0 END)
                AS HasMobileNo,
            MAX(CASE WHEN c.name = 'City' THEN 1 ELSE 0 END)
                AS HasCity,
            MAX(CASE WHEN c.name = 'District' THEN 1 ELSE 0 END)
                AS HasDistrict,
            MAX(CASE WHEN c.name = 'CreatedBy' THEN 1 ELSE 0 END)
                AS HasCreatedBy,
            MAX(CASE WHEN c.name = 'CreatedDate' THEN 1 ELSE 0 END)
                AS HasCreatedDate,
            MAX(
                CASE
                    WHEN c.name = 'DealerID'
                    THEN CONVERT(INT, c.is_identity)
                    ELSE 0
                END
            ) AS DealerIDIsIdentity
        FROM sys.tables t
        INNER JOIN sys.schemas s
            ON s.schema_id = t.schema_id
        INNER JOIN sys.columns c
            ON c.object_id = t.object_id
        GROUP BY
            s.name,
            t.name
        HAVING
            MAX(CASE WHEN c.name = 'DealerID' THEN 1 ELSE 0 END) = 1
            AND MAX(CASE WHEN c.name = 'DealerName' THEN 1 ELSE 0 END) = 1
        ORDER BY
            CASE
                WHEN @preferredTableName IS NOT NULL
                    AND t.name = @preferredTableName
                THEN 0
                WHEN t.name = 'tbl_DealerMaster' THEN 1
                WHEN t.name = 'tbl_Dealer' THEN 2
                WHEN t.name = 'DealerMaster' THEN 3
                ELSE 10
            END,
            t.name;
    `);

    if (!result.recordset?.length) {
        throw new Error(
            'Dealer table not found. Expected columns DealerID and DealerName.',
        );
    }

    dealerTableCache = result.recordset[0];
    return dealerTableCache;
};

const tableSql = (table) =>
    `${safeIdentifier(table.SchemaName)}.${safeIdentifier(table.TableName)}`;

const selectColumns = (table) => [
    'DealerID',
    'DealerName',
    table.HasMobileNo ? 'MobileNo' : "CAST('' AS NVARCHAR(50)) AS MobileNo",
    table.HasCity ? 'City' : "CAST('' AS NVARCHAR(150)) AS City",
    table.HasDistrict
        ? 'District'
        : "CAST('' AS NVARCHAR(150)) AS District",
].join(', ');

const getDealers = async (req, res) => {
    try {
        const table = await resolveDealerTable();
        const search = cleanText(req.query.search, 200);
        const limit = Math.max(
            1,
            Math.min(parseInt(req.query.limit, 10) || 200, 1000),
        );

        const request = new sql.Request();
        request.input('limit', sql.Int, limit);
        request.input('search', sql.NVarChar(250), `%${search}%`);

        let where = `
            WHERE DealerName IS NOT NULL
              AND LTRIM(RTRIM(DealerName)) <> ''
        `;

        if (search) {
            const conditions = [
                'DealerName LIKE @search',
            ];

            if (table.HasMobileNo) conditions.push('MobileNo LIKE @search');
            if (table.HasCity) conditions.push('City LIKE @search');
            if (table.HasDistrict) conditions.push('District LIKE @search');

            where += ` AND (${conditions.join(' OR ')})`;
        }

        const result = await request.query(`
            SELECT TOP (@limit)
                ${selectColumns(table)}
            FROM ${tableSql(table)}
            ${where}
            ORDER BY
                LTRIM(RTRIM(DealerName)) ASC,
                DealerID ASC;
        `);

        return res.status(200).json({
            success: true,
            table: `${table.SchemaName}.${table.TableName}`,
            total: result.recordset.length,
            data: result.recordset,
        });
    } catch (error) {
        console.error('❌ Dealer fetch error:', error);

        return res.status(500).json({
            success: false,
            message: 'Unable to fetch dealers.',
            error: error.message,
        });
    }
};

const findExistingDealer = async ({
    table,
    dealerName,
    mobileNo,
    request,
}) => {
    request.input('dealerName', sql.NVarChar(250), dealerName);
    request.input('mobileNo', sql.NVarChar(50), mobileNo || null);

    const conditions = [
        `LOWER(LTRIM(RTRIM(DealerName))) =
         LOWER(LTRIM(RTRIM(@dealerName)))`,
    ];

    if (table.HasMobileNo && mobileNo) {
        conditions.push(`
            REPLACE(
                REPLACE(
                    REPLACE(
                        REPLACE(ISNULL(MobileNo, ''), ' ', ''),
                        '-', ''
                    ),
                    '+91', ''
                ),
                '(', ''
            ) = @mobileNo
        `);
    }

    const result = await request.query(`
        SELECT TOP 1
            ${selectColumns(table)}
        FROM ${tableSql(table)}
        WHERE ${conditions.join(' OR ')}
        ORDER BY DealerID ASC;
    `);

    return result.recordset?.[0] || null;
};

const createDealer = async (req, res) => {
    let transaction = null;

    try {
        const table = await resolveDealerTable();

        const dealerName = cleanText(
            req.body.dealerName ?? req.body.DealerName,
            250,
        );

        const mobileNo = cleanMobile(
            req.body.mobileNo ??
                req.body.MobileNo ??
                req.body.dealerMobile,
        );

        const city = cleanText(req.body.city ?? req.body.City, 150);
        const district = cleanText(
            req.body.district ?? req.body.District,
            150,
        );

        if (!dealerName) {
            return res.status(400).json({
                success: false,
                message: 'Dealer name is required.',
            });
        }

        if (mobileNo && mobileNo.length !== 10) {
            return res.status(400).json({
                success: false,
                message: 'Dealer mobile number must contain 10 digits.',
            });
        }

        const existingRequest = new sql.Request();
        const existing = await findExistingDealer({
            table,
            dealerName,
            mobileNo,
            request: existingRequest,
        });

        if (existing) {
            return res.status(200).json({
                success: true,
                created: false,
                message: 'Existing dealer selected.',
                data: {
                    ...existing,
                    wasCreated: false,
                },
            });
        }

        transaction = new sql.Transaction();
        await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);

        const request = new sql.Request(transaction);

        const columns = [];
        const values = [];

        if (!table.DealerIDIsIdentity) {
            request.input('startingDealerID', sql.Int, 200000);

            const nextIdResult = await request.query(`
                SELECT
                    ISNULL(MAX(DealerID), @startingDealerID) + 1
                        AS NextDealerID
                FROM ${tableSql(table)} WITH (UPDLOCK, HOLDLOCK);
            `);

            const nextDealerId = Number(
                nextIdResult.recordset?.[0]?.NextDealerID || 200001,
            );

            request.input('dealerId', sql.Int, nextDealerId);
            columns.push('DealerID');
            values.push('@dealerId');
        }

        request.input('dealerName', sql.NVarChar(250), dealerName);
        columns.push('DealerName');
        values.push('@dealerName');

        if (table.HasMobileNo) {
            request.input(
                'mobileNo',
                sql.NVarChar(50),
                mobileNo || null,
            );
            columns.push('MobileNo');
            values.push('@mobileNo');
        }

        if (table.HasCity) {
            request.input('city', sql.NVarChar(150), city || null);
            columns.push('City');
            values.push('@city');
        }

        if (table.HasDistrict) {
            request.input(
                'district',
                sql.NVarChar(150),
                district || null,
            );
            columns.push('District');
            values.push('@district');
        }

        if (table.HasCreatedBy) {
            request.input(
                'createdBy',
                sql.Int,
                Number(req.user?.userId || req.user?.id || 0) || null,
            );
            columns.push('CreatedBy');
            values.push('@createdBy');
        }

        if (table.HasCreatedDate) {
            columns.push('CreatedDate');
            values.push('GETDATE()');
        }

        const insertResult = await request.query(`
            INSERT INTO ${tableSql(table)}
            (
                ${columns.map(safeIdentifier).join(', ')}
            )
            OUTPUT
                INSERTED.DealerID,
                INSERTED.DealerName
                ${
                    table.HasMobileNo
                        ? ', INSERTED.MobileNo'
                        : ", CAST('' AS NVARCHAR(50)) AS MobileNo"
                }
                ${
                    table.HasCity
                        ? ', INSERTED.City'
                        : ", CAST('' AS NVARCHAR(150)) AS City"
                }
                ${
                    table.HasDistrict
                        ? ', INSERTED.District'
                        : ", CAST('' AS NVARCHAR(150)) AS District"
                }
            VALUES
            (
                ${values.join(', ')}
            );
        `);

        await transaction.commit();
        transaction = null;

        return res.status(201).json({
            success: true,
            created: true,
            message: 'New dealer added successfully.',
            data: {
                ...insertResult.recordset[0],
                wasCreated: true,
            },
        });
    } catch (error) {
        if (transaction) {
            try {
                await transaction.rollback();
            } catch (_) {}
        }

        console.error('❌ Dealer create error:', error);

        return res.status(500).json({
            success: false,
            message: 'Unable to add dealer.',
            error: error.message,
        });
    }
};

module.exports = {
    getDealers,
    createDealer,
};