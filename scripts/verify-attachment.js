// Public GET verification, not a Plesk/authenticated file preview.
// node scripts/verify-attachment.js bill_1793432311286.jpg https://apiv1.jaivikinternational.org
const { URL } = require('node:url');

async function verifyAttachment(input, origin) {
    const base = new URL(origin);
    if (!['http:', 'https:'].includes(base.protocol)) throw new Error('Use an HTTP(S) image origin.');
    const normalized = input.trim().replace(/\\/g, '/');
    const relative = normalized.replace(/^\/?(?:src\/)?uploads\//i, '');
    const segments = relative.split('/');
    if (!relative || segments.some(part => !part || part.startsWith('.') || /[?#\x00]/.test(part))) {
        throw new Error('Use a filename or relative path inside uploads.');
    }
    const folder = base.hostname.replace(/^www\./, '') === 'jaivikinternational.org' ? 'Uploads' : 'uploads';
    const url = new URL(`/${folder}/${segments.map(encodeURIComponent).join('/')}`, base.origin);
    const res = await fetch(url, {
        headers: { 'Cache-Control': 'no-cache' },
        signal: AbortSignal.timeout(20000),
    });
    const type = res.headers.get('content-type') || '';
    const reader = res.body?.getReader();
    let prefix = Buffer.alloc(0);
    try {
        while (reader && prefix.length < 32) {
            const item = await reader.read();
            if (item.done) break;
            prefix = Buffer.concat([prefix, Buffer.from(item.value).subarray(0, 32 - prefix.length)]);
        }
    } finally { await reader?.cancel(); }
    const html = /text\/html|application\/xhtml/i.test(type) || /^\s*(?:<!doctype html|<html)/i.test(prefix.toString());
    const fileType = /^(?:image\/|video\/|application\/(?:pdf|octet-stream)(?:;|$))/i.test(type);
    const valid = res.ok && prefix.length > 0 && !html && fileType;
    return {
        url: url.href, status: res.status, contentType: type,
        handler: res.headers.get('x-attachment-handler'),
        fileBytesReturned: valid,
        result: valid ? 'PASS' : html ? 'FAIL_HTML_INSTEAD_OF_FILE' : 'FAIL_ATTACHMENT_RESPONSE',
    };
}

if (require.main === module) {
    if (!process.argv[2]) {
        console.error('Usage: node scripts/verify-attachment.js <filename or uploads path> [https://api-host]');
        process.exitCode = 2;
    } else {
        verifyAttachment(process.argv[2], process.argv[3] || 'https://apiv1.jaivikinternational.org')
            .then(result => {
                console.log(JSON.stringify(result, null, 2));
                if (!result.fileBytesReturned) process.exitCode = 1;
            })
            .catch(error => { console.error(error.message); process.exitCode = 1; });
    }
}
module.exports = { verifyAttachment };
