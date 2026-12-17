const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const { uploadDirectory } = require('../src/config/uploadStorage');
const apiRoot = path.resolve(__dirname, '..');

test('the single API storage directory is uploads beside server.js', () => {
  assert.equal(uploadDirectory, path.join(apiRoot, 'uploads'));
  assert.ok(path.isAbsolute(uploadDirectory));
});

test('storage does not follow IIS working-directory changes', () => {
  const previous = process.cwd();
  try {
    process.chdir(os.tmpdir());
    assert.equal(uploadDirectory, path.join(apiRoot, 'uploads'));
  } finally { process.chdir(previous); }
});
