# Image fix: exact old customer path and current API uploads

Checked 3 November 2026.

The exact old URL supplied by the user returns HTTP 200 image/jpeg with JPEG bytes. A read-only database check confirmed its ImagePath already contains the full Uploads/User/customer/filename path. No database path was changed.

## Frontend behavior

- Legacy Uploads/User/... documents now use the old www.jaivikinternational.org origin as the FIRST candidate (Link 1), preserving customer directories, filename spaces, parentheses and extension.
- Other known old site layouts retain Franchise, Product and admin subfolders.
- Old site images load directly as HTML images because that static host does not send Access-Control-Allow-Origin. This avoids an unnecessary failing canvas fetch. This is separate from an HTTP 404.
- New Node files such as /uploads/bill_<timestamp>.jpg, barcode_, photo1_, video_, and lowercase product/ uploads use the active API origin FIRST.
- There are still only two image candidates. No image URL contains /api/uploads and no extra image buttons or UI changes were added.

## API behavior

Use the actual SERVER_API project. Its only read/write storage is uploads beside server.js, deployed at httpdocs/apicrm/uploads. Demo src/uploads is excluded. Ticket and product controllers share that directory and new database paths remain relative /uploads/... . Existing records and image files were not rewritten or moved.

## Fresh deployment archives

The prior C:/Users/kunat/Downloads/SERVER_API/server.zip contained the original server.js and web.config, without the upload-handler fix. The updated source files had not automatically updated that archive. The live frontend also differed from the most recent local build.

The regenerated archives have NO extra wrapper folder:

1. Updated API archive: C:/Users/kunat/Downloads/SERVER_API/server.zip (also releases/server-image-fix.zip). Its root contains server.js, web.config, src/, scripts/, and tests. Merge/extract these files directly into httpdocs/apicrm. Keep the deployed .env, node_modules and main uploads folder and all images. Do not delete or replace the entire application directory. Restart the Plesk Node application with startup file server.js.
2. Frontend archive: releases/crm-image-frontend.zip. Its root contains index.html, main.dart.js, assets/, etc. Merge/extract directly into httpdocs. Preserve the existing main-site Web.config, Uploads folder, apicrm folder and other applications. Refresh the browser to load the new client.

The original API server.zip is backed up locally before regeneration. The new archives contain no .env, node_modules or customer uploads. This update does not change the separate jaivik_api source project. No dependency or schema upgrades are required.

## Verification

27 Flutter tests and 14 API tests passed. The URL tests use the exact full old customer path supplied by the user, including raw, encoded, Windows and absolute variants. The API tests verify the main folder and reject demo-only files.

The old customer URL is publicly readable. The known API example still returned IIS HTML 404 without the upload-handler marker during the pre-deployment check. The live server has not been changed in this update. Installing source files locally or uploading an obsolete archive does not change that live response.

After restarting the API, run from its deployed root:

    node scripts/check-attachment.js bill_1793432311286.jpg
    node scripts/verify-attachment.js bill_1793432311286.jpg https://apiv1.jaivikinternational.org

A successful main-folder image request returns 200 with an image content type and X-Attachment-Handler: uploads-v2. If an IIS HTML error remains without that marker, verify the deployed code/application and effective upload rewrite using an IIS Failed Request Trace. A file's presence in Plesk alone does not verify the public serving path.
