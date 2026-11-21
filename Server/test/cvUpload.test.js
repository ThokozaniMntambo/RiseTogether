const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { sample, zip, docx, pdf } = require('../testSupport/cvFiles.cjs');
const { extractCv } = require('../services/cvExtraction');
const { MAX_FILE_BYTES } = require('../services/cvUploadPolicy');
const { start } = require('../testSupport/platformFixture.cjs');
let fixture, user, other, invalidUser;
const file = (buffer, filename = 'CV.pdf', mime = 'application/pdf') => ({ buffer, filename, mime });
const parseDocx = buffer => extractCv(file(buffer, 'CV.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'));
async function register(email) { const response = await fetch(fixture.base + '/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Upload Student', email, password: 'University123!' }) }); return response.headers.get('set-cookie').split(';')[0]; }
async function upload(buffer, filename, mime, cookie = user, extra) {
  const form = new FormData(); form.append('file', new Blob([buffer], { type: mime }), filename); if (extra) form.append('user', 'other');
  return fetch(fixture.base + '/api/cv-upload', { method: 'POST', headers: cookie ? { Cookie: cookie } : {}, body: form });
}
before(async () => { fixture = await start(); user = await register('upload@example.com'); other = await register('private-other@example.com'); invalidUser = await register('invalid-upload@example.com'); });
after(async () => fixture.close());
test('real parsers extract PDF, DOCX and UTF-8 TXT text without changing storage', async () => {
  assert.match((await extractCv(file(pdf()))).text, /Diploma in Information Technology/);
  assert.equal((await parseDocx(docx())).text, sample);
  assert.equal((await extractCv(file(Buffer.from('Thokozani — ' + sample), 'CV.txt', 'text/plain'))).text, 'Thokozani — ' + sample);
  assert.equal(fixture.applicationCollections.ApplicantCv.size, 0);
});
test('file signatures, types, empty/binary/invalid UTF-8 and size limits fail safely', async () => {
  for (const value of [file(Buffer.from(sample), 'CV.pdf'), file(pdf(), 'CV.txt', 'text/plain'), file(Buffer.from('PK\x03\x04not a document'), 'CV.docx', 'application/zip'), file(Buffer.alloc(0)), file(Buffer.from([0xff, 0xfe, 0xff]), 'CV.txt', 'text/plain'), file(Buffer.from('CV\0binary'), 'CV.txt', 'text/plain'), file(Buffer.alloc(MAX_FILE_BYTES + 1), 'CV.txt', 'text/plain'), file(Buffer.from(sample), 'CV.exe', 'application/octet-stream')]) await assert.rejects(async () => extractCv(value), error => error.uploadError === true);
});
test('scanned/blank, malformed and encrypted PDFs produce actionable safe errors', async () => {
  await assert.rejects(extractCv(file(pdf(''))), { code: 'CV_SCANNED_PDF' });
  await assert.rejects(extractCv(file(Buffer.from('%PDF-1.4\nmalformed\n%%EOF\n'))), { code: 'CV_MALFORMED' });
  await assert.rejects(extractCv(file(pdf(sample, 'fixture-password'))), { code: 'CV_ENCRYPTED' });
  await assert.rejects(extractCv(file(pdf(sample, ''))), { code: 'CV_ENCRYPTED' });
});
test('DOCX rejects macros, XML entities, damaged text, encrypted entries and archive expansion bombs', async () => {
  await assert.rejects(parseDocx(docx(sample, [{ name: 'word/vbaProject.bin', data: 'macro' }])), { code: 'CV_UNSAFE_DOCUMENT' });
  await assert.rejects(parseDocx(docx(sample, [{ name: 'word/embeddings/oleObject1.bin', data: 'embedded' }])), { code: 'CV_UNSAFE_DOCUMENT' });
  await assert.rejects(parseDocx(docx(sample, [{ name: 'huge.xml', data: 'tiny', size: 40 * 1024 * 1024 }])), { code: 'CV_DOCUMENT_COMPLEX' });
  await assert.rejects(parseDocx(docx(sample, [{ name: 'encrypted.bin', data: 'secret', flags: 1 }])), { code: 'CV_ENCRYPTED' });
  await assert.rejects(parseDocx(docx(sample, [{ name: 'word/header1.xml', data: '<!DOCTYPE x [<!ENTITY leak SYSTEM "file:///private">]><x>&leak;</x>' }])), { code: 'CV_UNSAFE_DOCUMENT' });
  await assert.rejects(parseDocx(docx(sample, [{ name: 'word/header1.xml', data: '<broken>', badCrc: true }])), { code: 'CV_MALFORMED' });
  await assert.rejects(parseDocx(zip([{ name: 'arbitrary.txt', data: sample }])), { code: 'CV_FILE_CONTENT' });
});
test('text expansion and parser timeouts never return silently truncated successful output', async () => {
  await assert.rejects(parseDocx(docx('A'.repeat(34000))), { code: 'CV_TEXT_TOO_LONG' });
  await assert.rejects(extractCv(file(pdf()), { timeoutMs: 1 }), { code: 'CV_EXTRACTION_TIMEOUT' });
  const controller = new AbortController(); controller.abort(); await assert.rejects(extractCv(file(pdf()), { signal: controller.signal }), { code: 'CV_UPLOAD_ABORTED' });
});
test('upload API authenticates before extraction, applies CSRF checks and rejects extra fields', async () => {
  assert.equal((await upload(pdf(), 'CV.pdf', 'application/pdf', null)).status, 401);
  const denied = await fetch(fixture.base + '/api/cv-upload', { method: 'POST', headers: { Cookie: user, Origin: 'https://untrusted.example', 'Content-Type': 'application/json' }, body: '{}' }); assert.equal(denied.status, 403);
  assert.equal((await upload(Buffer.from(sample), 'CV.txt', 'text/plain', invalidUser, true)).status, 400);
  assert.equal((await upload(Buffer.from(sample), 'CV.pdf', 'application/pdf', invalidUser)).status, 422);
  assert.equal((await upload(Buffer.alloc(MAX_FILE_BYTES + 1), 'CV.txt', 'text/plain', invalidUser)).status, 413);
});
test('extraction is preview-only, logs no document content, and reuses encrypted CV/application APIs', async () => {
  const logs = [], originalLog = console.log, originalError = console.error, usage = require('../services/aiUsage'), originalReserve = usage.reserve; let calls = 0;
  console.log = (...args) => logs.push(args.join(' ')); console.error = (...args) => logs.push(args.join(' ')); usage.reserve = async () => { calls++; throw new Error('No AI call is allowed during extraction'); };
  let extracted;
  try {
    const response = await upload(docx(), 'Private applicant.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'); assert.equal(response.status, 200);
    const body = await response.json(); extracted = body.extracted;
    assert.equal(extracted.text, sample); assert.equal(body.saved, false); assert.equal(calls, 0); assert.equal(fixture.applicationCollections.ApplicantCv.size, 0);
    assert.ok(!logs.join('\n').includes(sample)); assert.ok(!logs.join('\n').includes('Private applicant'));
  } finally { console.log = originalLog; console.error = originalError; usage.reserve = originalReserve; }
  const edited = extracted.text + ' Reviewed and corrected before saving.';
  const saved = await fetch(fixture.base + '/api/cvs', { method: 'POST', headers: { Cookie: user, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Reviewed uploaded CV', text: edited }) }); assert.equal(saved.status, 201);
  const cv = (await saved.json()).cv;
  assert.equal((await fetch(fixture.base + `/api/cvs/${cv._id}`, { headers: { Cookie: other } })).status, 404);
  const stored = fixture.applicationCollections.ApplicantCv.get(cv._id); assert.ok(!stored.encrypted.includes(sample)); assert.equal(require('../services/applicationData').decrypt(stored.encrypted).text, edited);
  // Existing application routes bind the reviewed uploaded text to a saved profile and vacancy.
  const owner = [...fixture.users.values()][0]; owner.role = 'employer'; owner.employerName = 'Verified Upload Employer';
  const post = (path, body) => fetch(fixture.base + '/api' + path, { method: 'POST', headers: { Cookie: user, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const vacancy = (await (await post('/recruitment/vacancies', { title: 'Graduate Developer', employer: owner.employerName, location: 'Johannesburg', description: 'Build web applications with our verified team.', requirements: 'JavaScript, testing and teamwork.', employmentType: 'Full-time', deadline: new Date(Date.now() + 86400000).toISOString(), status: 'active' })).json()).vacancy;
  await fetch(fixture.base + '/api/workspace/profile', { method: 'PUT', headers: { Cookie: user, 'Content-Type': 'application/json' }, body: JSON.stringify({ education: 'Diploma', goals: 'Developer' }) });
  const body = { vacancyId: vacancy._id, cvId: cv._id, coverLetter: 'I would like to apply my JavaScript and testing skills to this graduate development opportunity.' };
  const preview = await (await post('/applications/preview', body)).json(); assert.equal(preview.details.cv.text, edited);
  const response = await post('/applications', { ...body, reviewToken: preview.reviewToken }); assert.equal(response.status, 201);
});
test('exactly 5 MB is accepted when extracted text stays within the existing text limit', async () => {
  const padded = Buffer.concat([Buffer.alloc(MAX_FILE_BYTES - Buffer.byteLength(sample), 32), Buffer.from(sample)]);
  const response = await upload(padded, 'Padded CV.txt', 'text/plain', other);
  assert.equal(response.status, 200); assert.equal((await response.json()).extracted.text, sample);
});
test('concurrent extraction is bounded and releases capacity for the next upload', async () => {
  const responses = await Promise.all([upload(pdf(), 'CV.pdf', 'application/pdf', other), upload(Buffer.from(sample), 'CV.txt', 'text/plain', other)]);
  assert.deepEqual(responses.map(response => response.status).sort(), [200, 503]);
  assert.equal((await upload(Buffer.from(sample), 'CV.txt', 'text/plain', other)).status, 200);
});
