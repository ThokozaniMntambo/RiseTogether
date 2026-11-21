const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { start } = require('../testSupport/platformFixture.cjs');
const d = require('../services/applicationData');
let fixture, applicant, stranger, employer, otherEmployer, admin, vacancy, cv, application, applicantId;
const posting = { title: 'Graduate Developer', employer: 'Verified Tech', location: 'Johannesburg', description: 'Build accessible web applications with our engineering team.', requirements: 'JavaScript, teamwork and a relevant qualification.', employmentType: 'Full-time', deadline: new Date(Date.now() + 86400000 * 30).toISOString(), status: 'active' };
const cvText = 'Education: Diploma in IT. Experience: Built and tested a college website. Skills: JavaScript, CSS and teamwork. '.repeat(3);
const coverLetter = 'I would like to contribute my JavaScript project experience and teamwork skills to this graduate role.';
async function request(path, method = 'GET', body, cookie = applicant) { return fetch(fixture.base + '/api' + path, { method, headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }); }
async function register(email, role = 'seeker', organization = '') {
  const response = await request('/auth/register', 'POST', { name: email.split('@')[0] + ' User', email, password: 'University123!', role: 'admin', employerName: 'Unverified' }, null);
  assert.equal(response.status, 201);
  const data = await response.json(); assert.equal(data.user.role, 'seeker', 'public role injection is ignored');
  const stored = fixture.users.get(data.user.id); stored.role = role; stored.employerName = organization;
  return { cookie: response.headers.get('set-cookie').split(';')[0], id: data.user.id };
}
before(async () => {
  fixture = await start();
  const first = await register('applicant@example.com'); applicant = first.cookie; applicantId = first.id;
  stranger = (await register('stranger@example.com')).cookie;
  employer = (await register('owner@example.com', 'employer', 'Verified Tech')).cookie;
  otherEmployer = (await register('other-owner@example.com', 'employer', 'Other Employer')).cookie;
  admin = (await register('admin@example.com', 'admin')).cookie;
});
after(async () => fixture.close());
test('only verified staff create vacancies, with field validation and ownership enforcement', async () => {
  assert.equal((await request('/recruitment/vacancies', 'POST', posting, null)).status, 401);
  assert.equal((await request('/recruitment/vacancies', 'POST', posting)).status, 403);
  assert.equal((await request('/recruitment/vacancies', 'GET')).status, 403);
  assert.equal((await request('/recruitment/vacancies', 'POST', { ...posting, employer: 'Impersonated Employer' }, employer)).status, 403);
  for (const change of [{ title: '' }, { deadline: 'invalid' }, { deadline: new Date(0).toISOString() }, { requirements: { $gt: '' } }, { employmentType: 'Invalid' }, { owner: applicantId }]) assert.equal((await request('/recruitment/vacancies', 'POST', { ...posting, ...change }, employer)).status, 422);
  const response = await request('/recruitment/vacancies', 'POST', posting, employer);
  assert.equal(response.status, 201); vacancy = (await response.json()).vacancy;
  assert.equal(vacancy.source, 'risetogether'); assert.equal(vacancy.owner, undefined);
  assert.equal((await (await request('/opportunities')).json()).vacancies.length, 1);
  assert.equal((await request(`/recruitment/vacancies/${vacancy._id}`, 'PUT', { ...posting, employer: 'Other Employer' }, otherEmployer)).status, 404);
  assert.equal((await request(`/recruitment/vacancies/${vacancy._id}`, 'PUT', posting)).status, 403);
});
test('CV intake is bounded, private, encrypted, and rejects binary/malformed content', async () => {
  for (const body of [{ name: 'CV', text: 'short' }, { name: 'CV', text: cvText, user: applicantId }, { name: 'CV', text: '\0'.repeat(200) }, { name: 'CV', text: '😀'.repeat(20000) }]) assert.equal((await request('/cvs', 'POST', body)).status, 422);
  const multipart = await fetch(fixture.base + '/api/cvs', { method: 'POST', headers: { Cookie: applicant }, body: new FormData() }); assert.equal(multipart.status, 422);
  assert.equal((await request('/cvs', 'POST', { name: 'CV', text: 'x'.repeat(200000) })).status, 413);
  const response = await request('/cvs', 'POST', { name: 'Graduate CV', text: cvText }); assert.equal(response.status, 201); cv = (await response.json()).cv;
  const stored = fixture.applicationCollections.ApplicantCv.get(cv._id);
  assert.ok(!stored.encrypted.includes('Education')); assert.equal(d.decrypt(stored.encrypted).text, cvText.trim());
  assert.equal((await (await request('/cvs')).json()).cvs[0].text, undefined);
  assert.equal((await request(`/cvs/${cv._id}`, 'GET', undefined, stranger)).status, 404);
  assert.equal((await request(`/cvs/${cv._id}`, 'DELETE', undefined, employer)).status, 404);
  assert.equal((await (await request(`/cvs/${cv._id}`)).json()).cv.text, cvText.trim());
});
test('review binds the saved profile, CV, cover letter, account and vacancy before real submission', async () => {
  const body = { vacancyId: vacancy._id, cvId: cv._id, coverLetter };
  assert.equal((await request('/applications/preview', 'POST', body)).status, 200, 'an account can apply without a saved career profile');
  await request('/workspace/profile', 'PUT', { education: 'Diploma in IT', goals: 'Graduate developer', skills: 'JavaScript' });
  assert.equal((await request('/applications/preview', 'POST', { ...body, coverLetter: 'x'.repeat(8001) })).status, 422);
  assert.equal((await request('/applications/preview', 'POST', { ...body, coverLetter: null })).status, 422);
  assert.equal((await request('/applications/preview', 'POST', body, stranger)).status, 404);
  assert.equal((await request('/applications/preview', 'POST', { ...body, owner: applicantId })).status, 422);
  const preview = await (await request('/applications/preview', 'POST', body)).json();
  assert.equal(preview.details.applicant.email, 'applicant@example.com');
  assert.equal((await request('/applications', 'POST', { ...body, reviewToken: preview.reviewToken, user: applicantId })).status, 422);
  assert.equal((await request('/applications', 'POST', { ...body, coverLetter: coverLetter + ' Changed', reviewToken: preview.reviewToken })).status, 409);
  const response = await request('/applications', 'POST', { ...body, reviewToken: preview.reviewToken });
  assert.equal(response.status, 201); application = (await response.json()).application;
  assert.match(application.reference, /^RT-[A-F0-9]{16}$/); assert.equal(application.status, 'Submitted');
  assert.equal((await request('/applications', 'POST', { ...body, reviewToken: preview.reviewToken })).status, 409);
  assert.equal(fixture.applicationCollections.Vacancy.get(vacancy._id).submissionCount, 1, 'duplicate transaction rolls back counter');
  const stored = fixture.applicationCollections.Application.get(application._id);
  assert.ok(!stored.encrypted.includes('applicant@example.com')); assert.equal(String(stored.user), applicantId);
  assert.equal(d.decrypt(stored.encrypted).coverLetter, coverLetter);
  assert.equal(d.decrypt(stored.encrypted).cv.id, cv._id);
});
test('applicant isolation and authorized owner/admin status updates preserve an audit history', async () => {
  assert.equal((await (await request('/applications')).json()).applications.length, 1);
  assert.equal((await (await request('/applications', 'GET', undefined, stranger)).json()).applications.length, 0);
  for (const cookie of [stranger, otherEmployer]) assert.equal((await request(`/applications/${application._id}`, 'GET', undefined, cookie)).status, 404);
  assert.equal((await request(`/applications/${application._id}`, 'GET', undefined, employer)).status, 200);
  assert.equal((await request(`/applications/${application._id}`, 'GET', undefined, admin)).status, 200);
  assert.equal((await request(`/recruitment/applications/${application._id}/status`, 'PATCH', { status: 'Offer' })).status, 403);
  assert.equal((await request(`/recruitment/applications/${application._id}/status`, 'PATCH', { status: 'Offer' }, otherEmployer)).status, 409);
  assert.equal((await request(`/recruitment/applications/${application._id}/status`, 'PATCH', { status: 'Fake' }, employer)).status, 422);
  for (const status of d.statuses.slice(1)) assert.equal((await request(`/recruitment/applications/${application._id}/status`, 'PATCH', { status }, employer)).status, 200);
  const full = (await (await request(`/applications/${application._id}`)).json()).application;
  assert.equal(full.status, 'Offer'); assert.equal(full.history.length, 5); assert.equal(full.history[0].actor, undefined);
  assert.equal((await request(`/recruitment/applications/${application._id}/status`, 'PATCH', { status: 'In Review' }, admin)).status, 200);
  assert.equal((await (await request('/recruitment/applications', 'GET', undefined, otherEmployer)).json()).applications.length, 0);
});
test('closure, expired deadlines and changed reviews reject submissions; CV deletion preserves submitted snapshots', async () => {
  const body = { vacancyId: vacancy._id, cvId: cv._id, coverLetter };
  const preview = await (await request('/applications/preview', 'POST', body)).json();
  await request(`/recruitment/vacancies/${vacancy._id}`, 'PUT', { ...posting, description: posting.description + ' Updated.' }, employer);
  assert.equal((await request('/applications', 'POST', { ...body, reviewToken: preview.reviewToken })).status, 409);
  assert.equal((await request(`/recruitment/vacancies/${vacancy._id}`, 'PUT', { ...posting, status: 'closed' }, employer)).status, 200);
  assert.equal((await (await request('/opportunities')).json()).vacancies.length, 0);
  assert.equal((await request('/applications/preview', 'POST', body)).status, 409);
  fixture.applicationCollections.Vacancy.get(vacancy._id).status = 'active';
  fixture.applicationCollections.Vacancy.get(vacancy._id).deadline = new Date(0);
  assert.equal((await request('/applications/preview', 'POST', body)).status, 409);
  assert.equal((await request(`/cvs/${cv._id}`, 'DELETE')).status, 200);
  assert.equal((await (await request(`/applications/${application._id}`)).json()).application.details.cv.name, 'Graduate CV');
});
test('external opportunities retain safe redirects and never become verified application submissions', async () => {
  const jobs = require('../services/jobs'), original = jobs.get;
  jobs.get = id => id === 'adzuna-real' ? { id, source: 'adzuna', title: 'External Developer', company: 'External Employer', applicationUrl: 'https://www.adzuna.co.za/jobs/land/ad/123' } : null;
  try {
    assert.equal((await request('/applications/external', 'POST', { jobId: 'demo-1' })).status, 422);
    assert.equal((await request('/applications/external', 'POST', { jobId: 'adzuna-missing', applicationUrl: 'https://evil.example' })).status, 422);
    for (let i = 0; i < 2; i++) assert.equal((await request('/applications/external', 'POST', { jobId: 'adzuna-real' })).status, 201);
    const items = (await (await request('/applications/external/list')).json()).opportunities;
    assert.equal(items.length, 1); assert.match(items[0].status, /submission unverified/); assert.equal(items[0].reference, undefined);
    assert.equal(items[0].applicationUrl, 'https://www.adzuna.co.za/jobs/land/ad/123');
    assert.deepEqual((await (await request('/applications/external/list', 'GET', undefined, stranger)).json()).opportunities, []);
  } finally { jobs.get = original; }
});
test('a first-time student can submit with only authenticated account details', async () => {
  const createdVacancy = await request('/recruitment/vacancies', 'POST', { ...posting, title: 'Fictional Demo Internship' }, employer);
  assert.equal(createdVacancy.status, 201);
  const body = { vacancyId: (await createdVacancy.json()).vacancy._id };
  assert.equal((await request('/applications/preview', 'POST', body, null)).status, 401);
  const preview = await request('/applications/preview', 'POST', body, stranger);
  assert.equal(preview.status, 200);
  const { details, reviewToken } = await preview.json();
  assert.equal(details.applicant.email, 'stranger@example.com');
  assert.deepEqual(details.applicant.profile, {});
  assert.equal(details.cv, null);
  assert.equal(details.coverLetter, '');
  assert.equal((await request('/applications', 'POST', { ...body, reviewToken }, applicant)).status, 409);
  const submitted = await request('/applications', 'POST', { ...body, reviewToken }, stranger);
  assert.equal(submitted.status, 201);
  const receipt = (await submitted.json()).application;
  assert.equal(receipt.status, 'Submitted');
  assert.equal(receipt.applicationType, 'Internal');
  assert.equal(receipt.location, posting.location);
  assert.equal((await request('/applications', 'POST', { ...body, reviewToken }, stranger)).status, 409);
  const list = await (await request('/applications', 'GET', undefined, stranger)).json();
  assert.equal(list.applications[0].reference, receipt.reference);
  assert.equal(list.applications[0].location, posting.location);
});
test('missing document key fails closed and encryption rejects altered ciphertext', () => {
  const key = process.env.APPLICATION_DATA_KEY;
  const cipher = d.encrypt({ confidential: 'private' });
  const parts = cipher.split('.'); parts[1] = Buffer.alloc(16).toString('base64');
  assert.throws(() => d.decrypt(parts.join('.')));
  delete process.env.APPLICATION_DATA_KEY;
  try { assert.throws(() => d.encrypt({ text: 'CV' }), /not configured/); } finally { process.env.APPLICATION_DATA_KEY = key; }
});
test('schema declares unique applicant/vacancy and reference indexes', () => {
  const indexes = require('../models/Application').schema.indexes();
  assert.ok(indexes.some(([fields, options]) => fields.user === 1 && fields.vacancy === 1 && options.unique));
  assert.ok(indexes.some(([fields, options]) => fields.reference === 1 && options.unique));
});
