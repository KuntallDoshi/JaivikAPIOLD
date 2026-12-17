// src/controllers/userController.js

const { sql } = require('../config/db');
const crypto = require('crypto');

const CONTROLLER_VERSION = 'USER_MASTER_ROLES_V8_2026_07_15';
console.log(`[BOOT] userController loaded: ${CONTROLLER_VERSION}`);

const ALLOWED_LIMITS = [10, 20, 50];
const USER_TYPE = 'User';
const ALLOWED_ROLES = ['Admin', 'Manager', 'Customer Care'];

const cleanText = (value) => String(value ?? '').trim();
const normalizeMobile = (value) => cleanText(value).replace(/\D/g, '');

const hashPassword = (password) => crypto
    .createHash('md5')
    .update(cleanText(password), 'utf16le')
    .digest('base64');

const safeHashPreview = (value) => {
    const text = cleanText(value);
    if (!text) return '(empty)';
    return `${text.substring(0, 6)}...${text.substring(Math.max(0, text.length - 4))} (len=${text.length})`;
};

const normalizeRole = (value, fallbackIsAdmin = '') => {
    // Preserve existing administrators created with the legacy IsAdmin flag.
    if (cleanText(fallbackIsAdmin).toLowerCase() === 'yes') return 'Admin';

    const role = cleanText(value).toLowerCase();

    if (role === 'admin') return 'Admin';
    if (role === 'manager') return 'Manager';
    if (
        role === 'customer care' ||
        role === 'customercare' ||
        role === 'customer-care' ||
        role === 'customer_care'
    ) {
        return 'Customer Care';
    }

    return cleanText(fallbackIsAdmin).toLowerCase() === 'yes'
        ? 'Admin'
        : 'Customer Care';
};

const roleToIsAdmin = (role) => normalizeRole(role) === 'Admin' ? 'Yes' : 'No';

const requestRole = (req) => normalizeRole(
    req.user?.userRole ?? req.user?.role,
    req.user?.isAdmin,
);

const isAdminRequest = (req) =>
    cleanText(req.user?.userType).toLowerCase() === 'user' &&
    requestRole(req) === 'Admin';

const addNoCacheHeaders = (res) => {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.set('Pragma', 'no-cache');
    res.set('Expires', '0');
    res.set('X-Controller-Version', CONTROLLER_VERSION);
};

const getRequesterAccess = (req) => {
    const role = requestRole(req);
    return {
        userId: Number(req.user?.id ?? req.user?.userId ?? 0) || null,
        userType: cleanText(req.user?.userType) || 'User',
        userRole: role,
        role,
        isAdmin: role === 'Admin' ? 'Yes' : 'No',
        canManageUserMaster: role === 'Admin',
        accessSource: req.user?.accessSource || 'jwt',
    };
};

let roleColumnReady = false;
let roleColumnPromise = null;

const ensureUserRoleColumn = async () => {
    if (roleColumnReady) return;
    if (roleColumnPromise) return roleColumnPromise;

    roleColumnPromise = (async () => {
        await sql.query(`
            IF COL_LENGTH('tbl_UserMaster', 'UserRole') IS NULL
            BEGIN
                ALTER TABLE tbl_UserMaster
                ADD UserRole NVARCHAR(50) NULL;
            END;

            UPDATE tbl_UserMaster
            SET UserRole = CASE
                WHEN LTRIM(RTRIM(ISNULL(IsAdmin, 'No'))) = 'Yes' THEN 'Admin'
                ELSE 'Customer Care'
            END
            WHERE UserType = 'User'
              AND (
                    UserRole IS NULL
                    OR LTRIM(RTRIM(UserRole)) = ''
                  );

            -- Reconcile old admin rows so they cannot accidentally become read-only.
            UPDATE tbl_UserMaster
            SET UserRole = 'Admin'
            WHERE UserType = 'User'
              AND LTRIM(RTRIM(ISNULL(IsAdmin, 'No'))) = 'Yes'
              AND LTRIM(RTRIM(ISNULL(UserRole, ''))) <> 'Admin';

            -- Keep the legacy IsAdmin flag synchronized with the new role field.
            UPDATE tbl_UserMaster
            SET IsAdmin = CASE
                WHEN LTRIM(RTRIM(ISNULL(UserRole, ''))) = 'Admin' THEN 'Yes'
                ELSE 'No'
            END
            WHERE UserType = 'User';
        `);

        roleColumnReady = true;
        console.log('[USER MASTER] ✅ UserRole column ready');
    })().finally(() => {
        roleColumnPromise = null;
    });

    return roleColumnPromise;
};

const userColumns = `
    UserID,
    UserType,
    UserRole,
    Name,
    MobileNo,
    EmailID,
    IsAdmin,
    IsActive,
    UserLastLogin
`;

const getUsers = async (req, res) => {
    addNoCacheHeaders(res);

    try {
        await ensureUserRoleColumn();

        const isAll = req.query.all === 'true';
        const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
        const requestedLimit = parseInt(req.query.limit, 10) || 10;
        const limit = ALLOWED_LIMITS.includes(requestedLimit)
            ? requestedLimit
            : 10;
        const search = cleanText(req.query.search);

        let whereClause = `WHERE UserType = @userType`;

        if (search) {
            whereClause += `
                AND (
                    Name LIKE @search
                    OR CAST(MobileNo AS NVARCHAR(100)) LIKE @search
                    OR EmailID LIKE @search
                    OR UserRole LIKE @search
                )
            `;
        }

        const makeRequest = () => {
            const request = new sql.Request();
            request.input('userType', sql.NVarChar, USER_TYPE);
            if (search) request.input('search', sql.NVarChar, `%${search}%`);
            return request;
        };

        const statsRequest = new sql.Request();
        statsRequest.input('userType', sql.NVarChar, USER_TYPE);

        const statsResult = await statsRequest.query(`
            SELECT
                COUNT(*) AS totalUsers,
                SUM(CASE WHEN UserRole = 'Admin' THEN 1 ELSE 0 END) AS adminUsers,
                SUM(CASE WHEN IsActive = 'Yes' THEN 1 ELSE 0 END) AS activeUsers
            FROM tbl_UserMaster
            WHERE UserType = @userType
        `);

        const rawStats = statsResult.recordset[0] || {};
        const stats = {
            totalUsers: Number(rawStats.totalUsers || 0),
            adminUsers: Number(rawStats.adminUsers || 0),
            activeUsers: Number(rawStats.activeUsers || 0),
        };

        console.log('[USER MASTER] GET /users', {
            requesterId: req.user?.id,
            requesterRole: requestRole(req),
            userTypeFilter: USER_TYPE,
            all: isAll,
            page,
            limit,
            search,
            stats,
        });

        if (isAll) {
            const allRequest = makeRequest();
            const allResult = await allRequest.query(`
                SELECT ${userColumns}
                FROM tbl_UserMaster
                ${whereClause}
                ORDER BY UserID DESC
            `);

            return res.status(200).json({
                controllerVersion: CONTROLLER_VERSION,
                success: true,
                data: allResult.recordset,
                total: allResult.recordset.length,
                stats,
                requesterAccess: getRequesterAccess(req),
            });
        }

        const countRequest = makeRequest();
        const countResult = await countRequest.query(`
            SELECT COUNT(*) AS total
            FROM tbl_UserMaster
            ${whereClause}
        `);

        const totalRecords = Number(countResult.recordset[0]?.total || 0);
        const totalPages = Math.max(Math.ceil(totalRecords / limit), 1);
        const safePage = Math.min(page, totalPages);
        const offset = (safePage - 1) * limit;

        const dataRequest = makeRequest();
        const result = await dataRequest.query(`
            SELECT ${userColumns}
            FROM tbl_UserMaster
            ${whereClause}
            ORDER BY UserID DESC
            OFFSET ${offset} ROWS
            FETCH NEXT ${limit} ROWS ONLY
        `);

        return res.status(200).json({
            controllerVersion: CONTROLLER_VERSION,
            success: true,
            data: result.recordset,
            total: totalRecords,
            page: safePage,
            limit,
            totalPages,
            stats,
            requesterAccess: getRequesterAccess(req),
        });
    } catch (error) {
        console.error('❌ [USER MASTER] Error fetching users:', error);
        console.error(error.stack);

        return res.status(500).json({
            success: false,
            message: 'Error fetching users',
            error: error.message,
            controllerVersion: CONTROLLER_VERSION,
        });
    }
};

const findDuplicateUserByMobile = async (mobile, excludeUserId = null) => {
    const request = new sql.Request();
    request.input('userType', sql.NVarChar, USER_TYPE);
    request.input('mobileNo', sql.NVarChar, mobile);

    let excludeSql = '';
    if (excludeUserId) {
        request.input('excludeUserId', sql.Int, Number(excludeUserId));
        excludeSql = 'AND UserID <> @excludeUserId';
    }

    const result = await request.query(`
        SELECT TOP 1 UserID, Name, MobileNo
        FROM tbl_UserMaster
        WHERE UserType = @userType
          AND CAST(MobileNo AS NVARCHAR(100)) = @mobileNo
          ${excludeSql}
    `);

    return result.recordset[0] || null;
};

const saveUser = async (req, res) => {
    addNoCacheHeaders(res);

    if (!isAdminRequest(req)) {
        return res.status(403).json({
            success: false,
            message: 'Only Admin can create or edit users.',
            controllerVersion: CONTROLLER_VERSION,
        });
    }

    const {
        id,
        name,
        mobileNo,
        email,
        password,
        userRole,
        isActive,
    } = req.body || {};

    const operationId = `USER-SAVE-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    try {
        await ensureUserRoleColumn();

        const safeName = cleanText(name);
        const safeMobileNo = normalizeMobile(mobileNo);
        const safeEmail = cleanText(email);
        const safeRole = normalizeRole(userRole);
        const safeIsAdmin = roleToIsAdmin(safeRole);
        const safeIsActive = cleanText(isActive).toLowerCase() === 'no'
            ? 'No'
            : 'Yes';
        const cleanPassword = cleanText(password);
        const numericId = id ? Number(id) : null;

        if (!ALLOWED_ROLES.includes(safeRole)) {
            return res.status(400).json({
                success: false,
                message: 'User role must be Admin, Manager, or Customer Care.',
            });
        }

        console.log(`\n================ ${operationId} ================`);
        console.log('[USER SAVE] Incoming data:', {
            requesterId: req.user?.id,
            requesterRole: requestRole(req),
            id: numericId,
            name: safeName,
            mobileNo: safeMobileNo,
            email: safeEmail,
            forcedUserType: USER_TYPE,
            userRole: safeRole,
            derivedIsAdmin: safeIsAdmin,
            isActive: safeIsActive,
            passwordProvided: Boolean(cleanPassword),
            passwordLength: cleanPassword.length,
        });

        if (!safeName || !safeMobileNo) {
            return res.status(400).json({
                success: false,
                message: 'Name and mobile number are required.',
            });
        }

        if (numericId) {
            const existingRequest = new sql.Request();
            existingRequest.input('id', sql.Int, numericId);
            existingRequest.input('userType', sql.NVarChar, USER_TYPE);

            const existingResult = await existingRequest.query(`
                SELECT TOP 1 UserID
                FROM tbl_UserMaster
                WHERE UserID = @id
                  AND UserType = @userType
            `);

            if (!existingResult.recordset.length) {
                return res.status(404).json({
                    success: false,
                    message: 'User not found.',
                });
            }

            const duplicate = await findDuplicateUserByMobile(
                safeMobileNo,
                numericId,
            );

            if (duplicate) {
                return res.status(409).json({
                    success: false,
                    message: 'Another User already uses this mobile number.',
                });
            }

            const updateRequest = new sql.Request();
            updateRequest.input('id', sql.Int, numericId);
            updateRequest.input('userType', sql.NVarChar, USER_TYPE);
            updateRequest.input('userRole', sql.NVarChar, safeRole);
            updateRequest.input('name', sql.NVarChar, safeName);
            updateRequest.input('mobileNo', sql.NVarChar, safeMobileNo);
            updateRequest.input('email', sql.NVarChar, safeEmail);
            updateRequest.input('isAdmin', sql.NVarChar, safeIsAdmin);
            updateRequest.input('isActive', sql.NVarChar, safeIsActive);

            let passwordSql = '';
            if (cleanPassword) {
                const hashedPassword = hashPassword(cleanPassword);
                updateRequest.input('password', sql.NVarChar, hashedPassword);
                passwordSql = ', Password = @password';
                console.log(
                    `[${operationId}] Admin password update hash:`,
                    safeHashPreview(hashedPassword),
                );
            }

            await updateRequest.query(`
                UPDATE tbl_UserMaster
                SET
                    Name = @name,
                    MobileNo = @mobileNo,
                    EmailID = @email,
                    UserType = @userType,
                    UserRole = @userRole,
                    IsAdmin = @isAdmin,
                    IsActive = @isActive
                    ${passwordSql}
                WHERE UserID = @id
                  AND UserType = @userType
            `);

            const readRequest = new sql.Request();
            readRequest.input('id', sql.Int, numericId);
            readRequest.input('userType', sql.NVarChar, USER_TYPE);

            const readResult = await readRequest.query(`
                SELECT TOP 1 ${userColumns}
                FROM tbl_UserMaster
                WHERE UserID = @id
                  AND UserType = @userType
            `);

            console.log(`[${operationId}] ✅ User updated`, readResult.recordset[0]);
            console.log(`================ END ${operationId} ================\n`);

            return res.status(200).json({
                controllerVersion: CONTROLLER_VERSION,
                success: true,
                message: 'User updated successfully',
                data: readResult.recordset[0] || null,
            });
        }

        if (!cleanPassword) {
            return res.status(400).json({
                success: false,
                message: 'Password is required for new users.',
            });
        }

        const duplicate = await findDuplicateUserByMobile(safeMobileNo);
        if (duplicate) {
            return res.status(409).json({
                success: false,
                message: 'A User with this mobile number already exists.',
            });
        }

        const hashedPassword = hashPassword(cleanPassword);

        const insertRequest = new sql.Request();
        insertRequest.input('userType', sql.NVarChar, USER_TYPE);
        insertRequest.input('userRole', sql.NVarChar, safeRole);
        insertRequest.input('name', sql.NVarChar, safeName);
        insertRequest.input('mobileNo', sql.NVarChar, safeMobileNo);
        insertRequest.input('email', sql.NVarChar, safeEmail);
        insertRequest.input('password', sql.NVarChar, hashedPassword);
        insertRequest.input('isAdmin', sql.NVarChar, safeIsAdmin);
        insertRequest.input('isActive', sql.NVarChar, safeIsActive);

        const insertResult = await insertRequest.query(`
            INSERT INTO tbl_UserMaster
                (
                    UserType,
                    UserRole,
                    Name,
                    MobileNo,
                    EmailID,
                    Password,
                    IsAdmin,
                    IsActive
                )
            OUTPUT INSERTED.UserID
            VALUES
                (
                    @userType,
                    @userRole,
                    @name,
                    @mobileNo,
                    @email,
                    @password,
                    @isAdmin,
                    @isActive
                )
        `);

        const insertedUserId = Number(insertResult.recordset[0]?.UserID || 0);

        if (!insertedUserId) {
            throw new Error('User insert completed but no UserID was returned.');
        }

        const verifyRequest = new sql.Request();
        verifyRequest.input('id', sql.Int, insertedUserId);
        verifyRequest.input('userType', sql.NVarChar, USER_TYPE);

        const verifyResult = await verifyRequest.query(`
            SELECT TOP 1
                ${userColumns},
                Password
            FROM tbl_UserMaster
            WHERE UserID = @id
              AND UserType = @userType
        `);

        const insertedRow = verifyResult.recordset[0] || null;

        if (!insertedRow) {
            throw new Error(
                `Inserted UserID ${insertedUserId} could not be read back.`,
            );
        }

        const storedHash = cleanText(insertedRow.Password);
        const hashMatches = storedHash === hashedPassword;

        console.log(`[${operationId}] SQL read-back row:`, {
            UserID: insertedRow.UserID,
            UserType: insertedRow.UserType,
            UserRole: insertedRow.UserRole,
            Name: insertedRow.Name,
            MobileNo: insertedRow.MobileNo,
            IsAdmin: insertedRow.IsAdmin,
            IsActive: insertedRow.IsActive,
            storedPassword: safeHashPreview(storedHash),
            expectedPassword: safeHashPreview(hashedPassword),
            hashMatches,
        });

        if (!hashMatches) {
            throw new Error(
                'New user was created, but stored password hash does not match the generated login hash.',
            );
        }

        console.log(`[${operationId}] ✅ New user created and credential verified`);
        console.log(`================ END ${operationId} ================\n`);

        const responseUser = {
            UserID: insertedRow.UserID,
            UserType: insertedRow.UserType,
            UserRole: insertedRow.UserRole,
            Name: insertedRow.Name,
            MobileNo: insertedRow.MobileNo,
            EmailID: insertedRow.EmailID,
            IsAdmin: insertedRow.IsAdmin,
            IsActive: insertedRow.IsActive,
            UserLastLogin: insertedRow.UserLastLogin,
        };

        return res.status(201).json({
            controllerVersion: CONTROLLER_VERSION,
            success: true,
            message: 'User created successfully',
            credentialReady: true,
            data: responseUser,
        });
    } catch (error) {
        console.error(`[${operationId}] ❌ USER SAVE ERROR:`);
        console.error(error);
        console.error(error.stack);

        return res.status(500).json({
            success: false,
            message: 'Error saving user',
            error: error.message,
            controllerVersion: CONTROLLER_VERSION,
        });
    }
};

const deleteUser = async (req, res) => {
    addNoCacheHeaders(res);

    if (!isAdminRequest(req)) {
        return res.status(403).json({
            success: false,
            message: 'Only Admin can delete users.',
        });
    }

    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({
            success: false,
            message: 'Invalid user ID.',
        });
    }

    try {
        await ensureUserRoleColumn();

        const request = new sql.Request();
        request.input('id', sql.Int, id);
        request.input('userType', sql.NVarChar, USER_TYPE);

        const result = await request.query(`
            DELETE FROM tbl_UserMaster
            WHERE UserID = @id
              AND UserType = @userType
        `);

        if (!result.rowsAffected || result.rowsAffected[0] === 0) {
            return res.status(404).json({
                success: false,
                message: 'User not found.',
            });
        }

        return res.status(200).json({
            success: true,
            message: 'User deleted successfully',
        });
    } catch (error) {
        console.error('❌ [USER DELETE] Error:', error);
        return res.status(500).json({
            success: false,
            message: 'Error deleting user',
            error: error.message,
        });
    }
};

const changeUserPassword = async (req, res) => {
    addNoCacheHeaders(res);

    if (!isAdminRequest(req)) {
        return res.status(403).json({
            success: false,
            message: 'Only Admin can change user passwords.',
        });
    }

    const userId = Number(req.body?.userId);
    const newPassword = cleanText(req.body?.newPassword);

    if (!Number.isInteger(userId) || userId <= 0 || !newPassword) {
        return res.status(400).json({
            success: false,
            message: 'Valid user ID and new password are required.',
        });
    }

    try {
        await ensureUserRoleColumn();

        const hashedPassword = hashPassword(newPassword);
        const request = new sql.Request();
        request.input('userId', sql.Int, userId);
        request.input('userType', sql.NVarChar, USER_TYPE);
        request.input('password', sql.NVarChar, hashedPassword);

        const result = await request.query(`
            UPDATE tbl_UserMaster
            SET Password = @password
            WHERE UserID = @userId
              AND UserType = @userType
        `);

        if (!result.rowsAffected || result.rowsAffected[0] === 0) {
            return res.status(404).json({
                success: false,
                message: 'User not found.',
            });
        }

        console.log('[PASSWORD CHANGE] ✅ Success', {
            requesterId: req.user?.id,
            requesterRole: requestRole(req),
            targetUserId: userId,
            passwordLength: newPassword.length,
            storedHash: safeHashPreview(hashedPassword),
        });

        return res.status(200).json({
            success: true,
            message: 'Password updated successfully!',
        });
    } catch (error) {
        console.error('❌ [PASSWORD CHANGE] Error:', error);
        return res.status(500).json({
            success: false,
            message: 'Server error while changing password',
            error: error.message,
        });
    }
};

module.exports = {
    getUsers,
    saveUser,
    deleteUser,
    changeUserPassword,
    ensureUserRoleColumn,
    normalizeRole,
};
