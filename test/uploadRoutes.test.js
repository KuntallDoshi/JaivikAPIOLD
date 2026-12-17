const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const { registerUploadRoutes } = require('../src/routes/uploadRoutes');
const { uploadDirectory } = require('../src/config/uploadStorage');
const { verifyAttachment } = require('../scripts/verify-attachment');

let fixtureRoot, server, base;
const image = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
before(async () => {
  fixtureRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'jaivik-upload-test-'));
  const directory = path.join(fixtureRoot, 'uploads');
  await fs.mkdir(directory);
  await fs.mkdir(path.join(fixtureRoot, 'src', 'uploads'), { recursive: true });
  await fs.writeFile(path.join(directory, 'bill_1793432311286.jpg'), image);
  await fs.writeFile(path.join(directory, 'bill with spaces.pdf'), '%PDF-1.4\nfixture');
  await fs.writeFile(path.join(directory, 'video.mp4'), '0123456789');
  await fs.writeFile(path.join(directory, '.hidden'), 'hidden');
  await fs.writeFile(path.join(fixtureRoot, 'private.txt'), 'private');
  await fs.writeFile(path.join(fixtureRoot, 'src', 'uploads', 'legacy.jpg'), image);
  for (const folder of ['franchises', 'parts']) {
    await fs.mkdir(path.join(directory, folder));
    await fs.writeFile(path.join(directory, folder, 'front image.jpg'), image);
    await fs.writeFile(path.join(directory, folder, 'back.jpg'), image);
  }
  const app = express();
  app.use(helmet());
  app.use(cors());
  registerUploadRoutes(app, { directory });
  app.get('/api/health', (req, res) => res.json({ status: 'ok' }));
  server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  if (fixtureRoot) await fs.rm(fixtureRoot, { recursive: true, force: true });
});

for (const route of ['/uploads', '/Uploads']) {
  test(`${route} returns stored image bytes and permits CRM display`, async () => {
    const res = await fetch(`${base}${route}/bill_1793432311286.jpg`, {
      headers: { Origin: 'https://jaivikinternational.org' },
    });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /^image\/jpeg/);
    assert.equal(res.headers.get('access-control-allow-origin'), '*');
    assert.equal(res.headers.get('cross-origin-resource-policy'), 'cross-origin');
    assert.equal(res.headers.get('x-attachment-handler'), 'uploads-v2');
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), image);
  });
}
test('demo src/uploads files and API-prefixed image URLs are excluded', async () => {
  for (const url of ['/uploads/legacy.jpg', '/src/uploads/legacy.jpg', '/api/uploads/legacy.jpg']) {
    const res = await fetch(`${base}${url}`);
    assert.equal(res.status, 404);
  }
});
test('PDF filenames with spaces and HEAD requests work', async () => {
  const res = await fetch(`${base}/uploads/bill%20with%20spaces.pdf`, { method: 'HEAD' });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /^application\/pdf/);
});
test('video byte ranges work for seeking', async () => {
  const res = await fetch(`${base}/uploads/video.mp4`, { headers: { Range: 'bytes=2-5' } });
  assert.equal(res.status, 206);
  assert.equal(res.headers.get('content-range'), 'bytes 2-5/10');
  assert.equal(await res.text(), '2345');
});
test('missing attachments return an explicit JSON error', async () => {
  const res = await fetch(`${base}/uploads/missing.jpg`);
  assert.equal(res.status, 404);
  assert.equal((await res.json()).code, 'ATTACHMENT_NOT_FOUND');
  assert.equal(res.headers.get('x-attachment-handler'), 'uploads-v2');
  assert.equal(res.headers.get('cache-control'), 'no-store');
});

test('franchise and both part images preserve nested paths and spaces', async () => {
  for (const folder of ['franchises', 'parts']) {
    for (const file of ['front%20image.jpg', 'back.jpg']) {
      const res = await fetch(`${base}/uploads/${folder}/${file}`);
      assert.equal(res.status, 200);
      assert.deepEqual(Buffer.from(await res.arrayBuffer()), image);
    }
  }
});

test('malformed encoding is a 400, not a missing-file or CORS error', async () => {
  const res = await fetch(`${base}/uploads/%zz.jpg`);
  assert.equal(res.status, 400);
  assert.equal((await res.json()).code, 'INVALID_ATTACHMENT_PATH');
});

test('deployment check verifies a public GET and distinguishes missing files', async () => {
  const found = await verifyAttachment('bill_1793432311286.jpg', `${base}/api`);
  assert.equal(found.result, 'PASS');
  assert.equal(found.handler, 'uploads-v2');
  assert.equal(found.url, `${base}/uploads/bill_1793432311286.jpg`);
  const missing = await verifyAttachment('missing.jpg', base);
  assert.equal(missing.status, 404);
  assert.equal(missing.fileBytesReturned, false);
});
test('hidden files, folder listings and traversal cannot expose files', async () => {
  for (const suffix of ['.hidden', '', '%2e%2e%2fprivate.txt']) {
    const res = await fetch(`${base}/uploads/${suffix}`);
    assert.equal(res.status, 404);
    assert.doesNotMatch(await res.text(), /private|hidden/);
  }
});
test('upload storage is absolute and resolves to the API uploads folder', () => {
  assert.ok(path.isAbsolute(uploadDirectory));
  assert.equal(uploadDirectory, path.resolve(__dirname, '..', 'uploads'));
});
test('API health and default security headers remain unaffected', async () => {
  const res = await fetch(`${base}/api/health`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cross-origin-resource-policy'), 'same-origin');
});
