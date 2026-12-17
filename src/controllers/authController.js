// src/controllers/authController.js

const { sql } = require('../config/db');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');

const CONTROLLER_VERSION = 'AUTH_LOGIN_ROLES_V8_2026_07_15';

// Keep this ON while diagnosing login issues in production terminal logs.
// After the issue is fixed, set AUTH_DEBUG=false in your .env file.
const AUTH_DEBUG =
    String(process.env.AUTH_DEBUG ?? 'true').toLowerCase() !== 'false';

console.log(`[BOOT] authController loaded: ${CONTROLLER_VERSION}`);

/**
 * Safely convert any value to a trimmed string.
 */
const cleanText = (value) => String(value ?? '').trim();

const normalizeUserRole = (value, fallbackIsAdmin = '') => {
    // Legacy compatibility: an existing IsAdmin='Yes' account must always
    // resolve as Admin, even if UserRole is stale or was migrated incorrectly.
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
        console.log('[AUTH] ✅ UserRole column ready');
    })().finally(() => {
        roleColumnPromise = null;
    });

    return roleColumnPromise;
};

/**
 * Keep digits only.
 *
 * Examples:
 * +91 7600067036 -> 917600067036
 * 76000-67036    -> 7600067036
 */
const normalizeMobile = (value) => cleanText(value).replace(/\D/g, '');

/**
 * Return the last 10 digits of a mobile number.
 */
const last10Digits = (value) => {
    const digits = normalizeMobile(value);
    return digits.length > 10 ? digits.slice(-10) : digits;
};

/**
 * Existing CRM password format:
 * MD5 of UTF-16LE password -> Base64.
 *
 * Password: 123
 * Hash: X6KF4b6+CmYj4zr8BKH71Q==
 */
const hashPasswordUtf16Le = (password) =>
    crypto
        .createHash('md5')
        .update(cleanText(password), 'utf16le')
        .digest('base64');

/**
 * Compatibility fallback for any legacy rows that may have been stored
 * using UTF-8 rather than UTF-16LE.
 */
const hashPasswordUtf8 = (password) =>
    crypto
        .createHash('md5')
        .update(cleanText(password), 'utf8')
        .digest('base64');

/**
 * Never print full stored password hashes in normal debug logs.
 */
const safeHashPreview = (value) => {
    const text = cleanText(value);

    if (!text) {
        return '(empty)';
    }

    if (text.length <= 10) {
        return `(len=${text.length})`;
    }

    return `${text.substring(0, 6)}...${text.substring(
        Math.max(0, text.length - 4),
    )} (len=${text.length})`;
};

const debugLog = (...args) => {
    if (AUTH_DEBUG) {
        console.log(...args);
    }
};

const isActiveRow = (row) => {
    const value = cleanText(row?.IsActive).toLowerCase();

    return (
        value === 'yes' ||
        value === '1' ||
        value === 'true' ||
        value === 'active'
    );
};

/**
 * Match against:
 * 1. Current CRM UTF-16LE MD5/Base64 format.
 * 2. Legacy UTF-8 MD5/Base64 format.
 * 3. Plain text only for legacy compatibility.
 *
 * The third check can be removed later after all old password rows are migrated.
 */
const passwordsMatch = (storedPassword, enteredPassword) => {
    const stored = cleanText(storedPassword);
    const entered = cleanText(enteredPassword);

    if (!stored || !entered) {
        return false;
    }

    const utf16Hash = hashPasswordUtf16Le(entered);
    const utf8Hash = hashPasswordUtf8(entered);

    return (
        stored === utf16Hash ||
        stored === utf8Hash ||
        stored === entered
    );
};

const loginUser = async (req, res) => {
    const requestId = `LOGIN-${Date.now()}-${Math.random()
        .toString(36)
        .slice(2, 7)}`;

    debugLog(`\n================ ${requestId} ================`);
    debugLog(
        `[${requestId}] Controller version: ${CONTROLLER_VERSION}`,
    );
    debugLog(
        `[${requestId}] Request body keys:`,
        Object.keys(req.body || {}),
    );

    try {
        const rawUsername =
            req.body?.username ??
            req.body?.userName ??
            req.body?.Username ??
            req.body?.mobileNo ??
            req.body?.MobileNo ??
            req.body?.mobileNumber ??
            req.body?.mobile ??
            req.body?.phone ??
            '';

        const rawPassword =
            req.body?.password ??
            req.body?.Password ??
            req.body?.pass ??
            '';

        const enteredMobile = cleanText(rawUsername);
        const mobileDigits = normalizeMobile(rawUsername);
        const mobileLast10 = last10Digits(rawUsername);
        const password = cleanText(rawPassword);

        debugLog(
            `[${requestId}] Entered mobile:`,
            enteredMobile || '(empty)',
        );
        debugLog(
            `[${requestId}] Normalized mobile:`,
            mobileDigits || '(empty)',
        );
        debugLog(
            `[${requestId}] Last 10 digits:`,
            mobileLast10 || '(empty)',
        );
        debugLog(
            `[${requestId}] Password provided:`,
            password.length > 0,
        );
        debugLog(
            `[${requestId}] Password length:`,
            password.length,
        );
        debugLog(
            `[${requestId}] Canonical UTF16LE hash:`,
            safeHashPreview(hashPasswordUtf16Le(password)),
        );
        debugLog(
            `[${requestId}] UTF8 compatibility hash:`,
            safeHashPreview(hashPasswordUtf8(password)),
        );

        if (!mobileDigits || !password) {
            console.error(
                `[${requestId}] ❌ LOGIN VALIDATION FAILED: mobile or password missing`,
            );

            return res.status(400).json({
                success: false,
                code: 'MISSING_CREDENTIALS',
                message: 'Mobile number and password are required.',
                controllerVersion: CONTROLLER_VERSION,
            });
        }

        await ensureUserRoleColumn();

        const request = new sql.Request();

        request.input('mobileDigits', sql.NVarChar(50), mobileDigits);
        request.input('mobileLast10', sql.NVarChar(10), mobileLast10);

        /**
         * IMPORTANT:
         * - Do not filter IsActive here because we want terminal logs to show
         *   whether the account exists but is inactive.
         * - tbl_UserMaster contains both User and Franchise records.
         * - Never blindly use recordset[0].
         */
        const result = await request.query(`
            SELECT
                UserID,
                UserType,
                UserRole,
                OrganisationName,
                Name,
                CAST(MobileNo AS NVARCHAR(100)) AS MobileNo,
                EmailID,
                Password,
                IsAdmin,
                IsActive,
                UserLastLogin
            FROM tbl_UserMaster
            WHERE
                REPLACE(
                    REPLACE(
                        REPLACE(
                            REPLACE(
                                REPLACE(
                                    REPLACE(
                                        LTRIM(
                                            RTRIM(
                                                CAST(
                                                    ISNULL(MobileNo, '')
                                                    AS NVARCHAR(100)
                                                )
                                            )
                                        ),
                                        ' ',
                                        ''
                                    ),
                                    '-',
                                    ''
                                ),
                                '(',
                                ''
                            ),
                            ')',
                            ''
                        ),
                        '+',
                        ''
                    ),
                    '.',
                    ''
                ) = @mobileDigits

                OR RIGHT(
                    REPLACE(
                        REPLACE(
                            REPLACE(
                                REPLACE(
                                    REPLACE(
                                        REPLACE(
                                            LTRIM(
                                                RTRIM(
                                                    CAST(
                                                        ISNULL(MobileNo, '')
                                                        AS NVARCHAR(100)
                                                    )
                                                )
                                            ),
                                            ' ',
                                            ''
                                        ),
                                        '-',
                                        ''
                                    ),
                                    '(',
                                    ''
                                ),
                                ')',
                                ''
                            ),
                            '+',
                            ''
                        ),
                        '.',
                        ''
                    ),
                    10
                ) = @mobileLast10

            ORDER BY
                CASE
                    WHEN LTRIM(RTRIM(UserType)) = 'User' THEN 0
                    ELSE 1
                END,
                UserID DESC
        `);

        const candidates = Array.isArray(result.recordset)
            ? result.recordset
            : [];

        debugLog(
            `[${requestId}] Matching DB rows found: ${candidates.length}`,
        );

        candidates.forEach((candidate, index) => {
            debugLog(
                `[${requestId}] Candidate #${index + 1}:`,
                {
                    UserID: candidate.UserID,
                    UserType: candidate.UserType,
                    UserRole: candidate.UserRole,
                    Name: candidate.Name,
                    MobileNo: candidate.MobileNo,
                    IsAdmin: candidate.IsAdmin,
                    IsActive: candidate.IsActive,
                    storedPassword: safeHashPreview(candidate.Password),
                    passwordMatches: passwordsMatch(
                        candidate.Password,
                        password,
                    ),
                },
            );
        });

        if (candidates.length === 0) {
            console.error(
                `[${requestId}] ❌ LOGIN FAILED: no DB row found for mobile ${enteredMobile}`,
            );

            return res.status(401).json({
                success: false,
                code: 'USER_NOT_FOUND',
                message: 'Invalid mobile number or user not found.',
                controllerVersion: CONTROLLER_VERSION,
                debugCode: AUTH_DEBUG ? 'NO_MOBILE_MATCH' : undefined,
            });
        }

        const activeCandidates = candidates.filter(isActiveRow);

        debugLog(
            `[${requestId}] Active matching rows: ${activeCandidates.length}`,
        );

        if (activeCandidates.length === 0) {
            console.error(
                `[${requestId}] ❌ LOGIN FAILED: matching row exists but IsActive is not Yes`,
            );

            return res.status(401).json({
                success: false,
                code: 'USER_INACTIVE',
                message: 'User is inactive. Please contact administrator.',
                controllerVersion: CONTROLLER_VERSION,
                debugCode: AUTH_DEBUG ? 'USER_INACTIVE' : undefined,
            });
        }

        /**
         * Preserve the existing admin development bypass.
         * Remove this completely in production when no longer needed.
         */
        const isDevBypass =
            mobileLast10 === '6356889900' &&
            password === 'Admin@Jaivik26';

        let user = null;

        if (isDevBypass) {
            debugLog(
                `[${requestId}] Development admin bypass matched.`,
            );

            user =
                activeCandidates.find(
                    (candidate) =>
                        cleanText(candidate.UserType) === 'User',
                ) || activeCandidates[0];
        } else {
            /**
             * Prefer UserType='User' when the same mobile exists on multiple
             * rows, but still allow Franchise login if that is part of the app.
             */
            user =
                activeCandidates.find(
                    (candidate) =>
                        cleanText(candidate.UserType) === 'User' &&
                        passwordsMatch(candidate.Password, password),
                ) ||
                activeCandidates.find((candidate) =>
                    passwordsMatch(candidate.Password, password),
                );
        }

        if (!user) {
            console.error(
                `[${requestId}] ❌ LOGIN FAILED: password did not match any active row`,
            );

            console.error(
                `[${requestId}] Entered UTF16LE hash:`,
                safeHashPreview(hashPasswordUtf16Le(password)),
            );

            console.error(
                `[${requestId}] Candidate stored hashes:`,
                activeCandidates.map((candidate) => ({
                    UserID: candidate.UserID,
                    UserType: candidate.UserType,
                    storedPassword: safeHashPreview(candidate.Password),
                })),
            );

            return res.status(401).json({
                success: false,
                code: 'PASSWORD_MISMATCH',
                message: 'Invalid password.',
                controllerVersion: CONTROLLER_VERSION,
                debugCode: AUTH_DEBUG ? 'PASSWORD_MISMATCH' : undefined,
            });
        }

        const tokenUserType = cleanText(user.UserType) || 'User';

        const tokenUserRole = tokenUserType.toLowerCase() === 'user'
            ? normalizeUserRole(user.UserRole, user.IsAdmin)
            : tokenUserType;

        // Keep IsAdmin only for backward compatibility. Role is now the source
        // of truth for CRM permissions.
        const tokenIsAdmin = tokenUserRole === 'Admin' ? 'Yes' : 'No';

        const token = jwt.sign(
            {
                id: Number(user.UserID),
                userId: Number(user.UserID),
                name: cleanText(user.Name),
                mobileNo: cleanText(user.MobileNo),
                userType: tokenUserType,
                userRole: tokenUserRole,
                role: tokenUserRole,
                isAdmin: tokenIsAdmin,
            },
            process.env.JWT_SECRET || 'fallback_secret_key',
            {
                expiresIn: '30d',
            },
        );

        /**
         * UserLastLogin failure must never block a successful login.
         */
        try {
            const auditRequest = new sql.Request();

            auditRequest.input(
                'userId',
                sql.Int,
                Number(user.UserID),
            );

            await auditRequest.query(`
                UPDATE tbl_UserMaster
                SET UserLastLogin = GETDATE()
                WHERE UserID = @userId
            `);
        } catch (auditError) {
            console.warn(
                `[${requestId}] ⚠️ Could not update UserLastLogin:`,
                auditError.message,
            );
        }

        console.log(`[${requestId}] ✅ LOGIN SUCCESS`, {
            UserID: user.UserID,
            UserType: user.UserType,
            UserRole: tokenUserRole,
            Name: user.Name,
            MobileNo: user.MobileNo,
            IsAdmin: user.IsAdmin,
        });

        debugLog(
            `================ END ${requestId} ================\n`,
        );

        return res.status(200).json({
            success: true,
            message: 'Login successful',
            controllerVersion: CONTROLLER_VERSION,
            user: {
                userId: Number(user.UserID),
                name: cleanText(user.Name),
                mobileNo: cleanText(user.MobileNo),
                emailId: cleanText(user.EmailID),
                userType: tokenUserType,
                userRole: tokenUserRole,
                role: tokenUserRole,
                isAdmin: tokenIsAdmin,
            },
            token,
        });
    } catch (error) {
        console.error(
            `[${requestId}] ❌ LOGIN SERVER ERROR:`,
        );
        console.error(error);
        console.error('Stack:', error.stack);
        console.error(
            `================ END ${requestId} ================\n`,
        );

        return res.status(500).json({
            success: false,
            code: 'LOGIN_SERVER_ERROR',
            message: 'Server error during login.',
            error: error.message,
            controllerVersion: CONTROLLER_VERSION,
            debugCode: AUTH_DEBUG ? 'LOGIN_SERVER_ERROR' : undefined,
        });
    }
};

module.exports = {
    loginUser,
    passwordsMatch,
    hashPasswordUtf16Le,
    normalizeUserRole,
    ensureUserRoleColumn,
};
