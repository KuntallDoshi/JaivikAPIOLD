// src/middlewares/authMiddleware.js

const jwt = require('jsonwebtoken');
const { sql } = require('../config/db');

const AUTH_MIDDLEWARE_VERSION = 'AUTH_ROLE_DB_SYNC_V8_2026_07_15';
console.log(`[BOOT] authMiddleware loaded: ${AUTH_MIDDLEWARE_VERSION}`);

const cleanText = (value) => String(value ?? '').trim();

/**
 * Role resolution rules:
 * 1. Legacy IsAdmin='Yes' always remains Admin for backward compatibility.
 * 2. Otherwise use explicit UserRole.
 * 3. Default CRM role is Customer Care.
 */
const normalizeRole = (value, fallbackIsAdmin = '') => {
    const isAdmin = cleanText(fallbackIsAdmin).toLowerCase() === 'yes';
    if (isAdmin) return 'Admin';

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

    return 'Customer Care';
};

/**
 * Refresh the role from tbl_UserMaster on every protected CRM request.
 * This prevents stale JWT values from making an Admin appear read-only.
 */
const hydrateCurrentUserFromDatabase = async (decoded) => {
    const userId = Number(decoded?.id ?? decoded?.userId);

    if (!Number.isInteger(userId) || userId <= 0) {
        return decoded;
    }

    const request = new sql.Request();
    request.input('userId', sql.Int, userId);

    const result = await request.query(`
        SELECT TOP 1
            UserID,
            UserType,
            UserRole,
            Name,
            MobileNo,
            EmailID,
            IsAdmin,
            IsActive
        FROM tbl_UserMaster
        WHERE UserID = @userId
    `);

    const row = result.recordset?.[0];
    if (!row) return decoded;

    const userType = cleanText(row.UserType) || cleanText(decoded.userType);

    // Keep Franchise and other non-CRM users working with their existing token.
    if (userType.toLowerCase() !== 'user') {
        return {
            ...decoded,
            id: Number(row.UserID),
            userId: Number(row.UserID),
            name: cleanText(row.Name) || cleanText(decoded.name),
            mobileNo: cleanText(row.MobileNo) || cleanText(decoded.mobileNo),
            userType,
            isAdmin: cleanText(row.IsAdmin) || cleanText(decoded.isAdmin),
        };
    }

    const resolvedRole = normalizeRole(row.UserRole, row.IsAdmin);
    const resolvedIsAdmin = resolvedRole === 'Admin' ? 'Yes' : 'No';

    console.log('[AUTH ROLE SYNC]', {
        userId: row.UserID,
        dbUserType: row.UserType,
        dbUserRole: row.UserRole,
        dbIsAdmin: row.IsAdmin,
        resolvedRole,
    });

    return {
        ...decoded,
        id: Number(row.UserID),
        userId: Number(row.UserID),
        name: cleanText(row.Name),
        mobileNo: cleanText(row.MobileNo),
        emailId: cleanText(row.EmailID),
        userType: 'User',
        userRole: resolvedRole,
        role: resolvedRole,
        isAdmin: resolvedIsAdmin,
        isActive: cleanText(row.IsActive),
        accessSource: 'database',
    };
};

const protect = async (req, res, next) => {
    const authorization = req.headers.authorization;

    if (!authorization || !authorization.startsWith('Bearer ')) {
        return res.status(401).json({
            success: false,
            message: 'Not authorized, no token',
        });
    }

    try {
        const token = authorization.split(' ')[1];
        const decoded = jwt.verify(
            token,
            process.env.JWT_SECRET || 'fallback_secret_key',
        );

        req.user = await hydrateCurrentUserFromDatabase(decoded);
        return next();
    } catch (error) {
        console.error('❌ AUTH TOKEN / ROLE SYNC ERROR:', error.message);
        console.error(error.stack);

        return res.status(401).json({
            success: false,
            message: 'Not authorized, token failed',
        });
    }
};

const getRequestRole = (req) => normalizeRole(
    req.user?.userRole ?? req.user?.role,
    req.user?.isAdmin,
);

const isCrmUser = (req) =>
    cleanText(req.user?.userType).toLowerCase() === 'user';

const userMasterRead = (req, res, next) => {
    const role = getRequestRole(req);
    const allowed = ['Admin', 'Manager', 'Customer Care'];

    if (!isCrmUser(req) || !allowed.includes(role)) {
        return res.status(403).json({
            success: false,
            message: 'CRM user access is required.',
        });
    }

    req.userRole = role;
    return next();
};

const adminOnly = (req, res, next) => {
    const role = getRequestRole(req);

    if (!isCrmUser(req) || role !== 'Admin') {
        console.error('❌ ADMIN-ONLY ACCESS BLOCKED:', {
            userId: req.user?.id,
            userType: req.user?.userType,
            userRole: role,
            isAdmin: req.user?.isAdmin,
            accessSource: req.user?.accessSource,
        });

        return res.status(403).json({
            success: false,
            message: 'Admin role is required.',
        });
    }

    req.userRole = role;
    return next();
};

const managerOrAdmin = (req, res, next) => {
    const role = getRequestRole(req);

    if (!isCrmUser(req) || !['Admin', 'Manager'].includes(role)) {
        return res.status(403).json({
            success: false,
            message: 'Admin or Manager role is required.',
        });
    }

    req.userRole = role;
    return next();
};

module.exports = {
    protect,
    userMasterRead,
    adminOnly,
    managerOrAdmin,
    getRequestRole,
    normalizeRole,
    hydrateCurrentUserFromDatabase,
};
