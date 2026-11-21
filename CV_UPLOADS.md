# Private CV uploads — Phase 5

CV Coach and hosted-vacancy applications accept PDF, DOCX and UTF-8 TXT files up to 5 MiB (5,242,880 bytes). Browse Files, keyboard access and drag-and-drop use the same authenticated backend extraction endpoint. Manual copy-and-paste remains available.

## Review and reuse

Uploading extracts an editable preview; it neither saves the CV nor calls OpenAI. Review and correct the text first. CV Coach has an explicit **Save CV privately** action using the existing encrypted `/api/cvs` API. Application Review saves a new CV privately and builds the existing signed review snapshot; submission still requires consent. Previously saved CVs remain selectable. Only extracted text is retained, never the original file or its layout. AI analysis sends the reviewed text to the existing AI endpoint only when requested.

The existing limits remain: saved CVs require 100–32,000 characters and at most 64 KiB UTF-8; AI CV analysis accepts at most 18,000 characters. Oversized extracted text fails visibly without silent truncation. Short previews may be edited before saving. Existing encrypted application snapshots, ownership checks and review tokens are unchanged. There is no database migration or new document bucket.

## Backend boundaries

`POST /api/cv-upload` accepts exactly one multipart `file`, authenticated with the existing JWT cookie and cross-site protections. It returns `{ extracted: { text, filename, format, warnings, pages? }, saved: false }`. No client-supplied user ID or extra form fields are accepted. File extensions, MIME types, signatures and document structure are checked independently. Authenticated responses use the existing no-store policy.

Extraction runs in a disposable worker with no application environment secrets, disabled network fetch, discarded output, a 128 MiB JavaScript heap limit and a 20-second deadline. One upload/extraction runs per backend process; concurrent requests receive a retry message. Each account has six upload attempts per minute. Receiving the multipart body has a 15-second deadline. These conservative limits suit the presentation; large-scale worker pools and distributed quotas are not implemented. JavaScript heap limits are not a whole-process memory sandbox.

- PDF uses PDF.js text extraction only, with evaluation, rendering and resource fetching disabled. PDFs are limited to 30 pages. Encrypted PDFs, including empty-password encryption, are rejected. Image-only/blank PDFs report unavailable text extraction; there is no OCR. Partially empty PDFs warn about missing text.
- DOCX is read in memory using bounded ZIP/XML parsing, without extracting files to disk. Limits include 200 entries, 20 MiB declared expanded archive data, 10 MiB per entry and 2 MiB per parsed XML part. Expansion ratios, entry paths, CRC, XML nesting and document structure are checked. Encrypted ZIP entries, protected documents, macros, embedded objects and XML DTD/entities are rejected. No external relationship is fetched or executed.
- TXT must contain valid UTF-8 text, with no binary controls. Renaming a binary document to TXT does not make it acceptable.

Safe fixed errors exclude parser internals and CV text. Neither document text nor filenames are logged by this path. The original upload exists transiently in memory and is discarded; the parent buffer is cleared and the worker terminated after processing. This does not promise forensic erasure of every temporary native allocation. Render should use the existing Node 24 configuration and lockfile (`npm ci --omit=dev`). Four pinned backend packages were added: busboy, pdfjs-dist, saxes and yauzl; no frontend dependency was added.

## Deployment and verification

The Vercel same-origin `/api/*` rewrite forwards multipart requests to Render. PDF parsing belongs on Render, not in a Vercel function. A production-style local HTTPS proxy browser test covers real multipart transport and cookie authentication. Public-host upload limits/timeouts still require acceptance testing after an approved deployment; any lower platform body limit takes precedence over the application's 5 MiB limit. No deployment or paid AI call is needed to test extraction.

No new environment variables are required. Saving still requires the existing stable `APPLICATION_DATA_KEY`; MongoDB, authentication and AI retain their existing configuration. Phase 5 does not change `Server/Server.js`, DNS resolver configuration or `DNS_SERVERS` support.

Tests use synthetic documents and mocked persistence/providers. Server coverage includes valid formats, encrypted/scanned/malformed documents, oversized uploads, archive/XML abuse, timeout/abort, capacity cleanup, authentication, CSRF, no automatic AI/storage, encrypted private saving, isolation and application reuse. Browser coverage includes PDF/DOCX/TXT selection, drag-and-drop, retained preview after a scanned-PDF failure, editable private saving, saved-CV selection, review/submission and responsive screenshots under `Client/node_modules/.tmp/platform-ui/`. No real Atlas data or paid provider requests are used.

Complex columns, tables, headers and formatting can produce imperfect reading order. Users must review the extracted preview. Original downloadable attachments, OCR, legacy `.doc`, non-UTF-8 TXT and password-protected documents are outside this phase.

## Phase 5 verification results

- Server `npm test`: 142 passed, including nine upload/extraction integration tests.
- Client `npm test`: 106 passed.
- Client `npm run lint`: zero errors; eight existing warnings in auth, JobSearch and App.
- Production build: passed; existing main-bundle size warning remains (approximately 623 kB minified).
- `node test/platform-browser.mjs`: passed.
- `npm run test:deployment`: passed, including the built HTTPS proxy with real browser multipart requests and secure cookies.
- Mobile upload screenshot inspected at 390 px width; no horizontal overflow detected.

The server has no separate lint script. These results verify local parsing and application behavior with synthetic files and mocked MongoDB/AI, not live public deployment or live AI analysis.
