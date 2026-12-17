const express = require('express');
const { uploadDirectory } = require('../config/uploadStorage');

function registerUploadRoutes(app, { directory = uploadDirectory } = {}) {
    const router = express.Router();
    router.use((req, res, next) => {
        // Also present on missing files: identifies Node's response versus an
        // IIS error page or a deployment still running the old server.js.
        res.setHeader('X-Attachment-Handler', 'uploads-v2');
        res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
        try {
            decodeURIComponent(req.path);
        } catch (error) {
            error.status = 400;
            return next(error);
        }
        next();
    });
    router.use(express.static(directory, {
        dotfiles: 'deny',
        index: false,
        redirect: false,
    }));
    router.use((req, res) => res.set('Cache-Control', 'no-store').status(404).json({
        success: false,
        code: 'ATTACHMENT_NOT_FOUND',
        message: 'This attachment is not present in the API upload storage.',
    }));
    router.use((error, req, res, next) => {
        if (res.headersSent) return next(error);
        const invalid = error.status === 400;
        const denied = error.code === 'EACCES' || error.code === 'EPERM' || error.status === 403;
        const status = invalid ? 400 : denied ? 403 : 500;
        if (!invalid) console.error('Attachment storage read failed:', error.code || error.message);
        res.set('Cache-Control', 'no-store').status(status).json({
            success: false,
            code: invalid ? 'INVALID_ATTACHMENT_PATH' : denied ? 'ATTACHMENT_ACCESS_DENIED' : 'ATTACHMENT_READ_FAILED',
            message: invalid ? 'Invalid attachment path.' : 'The server could not read this attachment.',
        });
    });
    // Static files are exposed at the host root, independently of /api routes.
    app.use('/uploads', router);
}

module.exports = { registerUploadRoutes };
