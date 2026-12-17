// Read-only diagnostic. Run from the deployed API folder:
// node scripts/check-attachment.js bill_1793432311286.jpg
const fs = require('node:fs');
const path = require('node:path');
require('dotenv').config({ path: path.resolve(__dirname, '..', '.env'), quiet: true });
const { uploadDirectory } = require('../src/config/uploadStorage');
const input = process.argv[2];
if (!input) {
    console.error('Usage: node scripts/check-attachment.js <filename or relative uploads path>');
    process.exit(2);
}
const normalized = input.replace(/\\/g, '/').replace(/^\/?(?:src\/)?uploads\//i, '');
const roots = [uploadDirectory];
let found = false;
for (const root of roots) {
    const file = path.resolve(root, normalized);
    const relative = path.relative(root, file);
    if (relative.startsWith('..') || path.isAbsolute(relative)) {
        console.error('Invalid attachment path. Use a path inside uploads.');
        process.exit(2);
    }
    try {
        const stat = fs.statSync(file);
        if (!stat.isFile()) {
            console.log(JSON.stringify({ path: file, result: 'NOT_A_FILE' }));
            continue;
        }
        fs.accessSync(file, fs.constants.R_OK);
        const handle = fs.openSync(file, 'r');
        try {
            const prefix = Buffer.alloc(12);
            const bytesRead = fs.readSync(handle, prefix, 0, prefix.length, 0);
            console.log(JSON.stringify({ path: file, result: 'READABLE', size: stat.size,
                fileSignature: prefix.subarray(0, bytesRead).toString('hex') }));
        } finally { fs.closeSync(handle); }
        found = true;
    } catch (error) {
        console.log(JSON.stringify({ path: file, result: error.code || 'ERROR' }));
    }
}
if (!found) process.exitCode = 1;
