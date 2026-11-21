const { createCipheriv, createDecipheriv, randomBytes, createHash, createHmac } = require('node:crypto');
const jwt = require('jsonwebtoken');
const statuses = ['Submitted', 'In Review', 'Interview', 'Rejected', 'Offer'];
const types = ['Full-time', 'Part-time', 'Permanent', 'Contract', 'Internship', 'Graduate Programme'];
const role = user => ['employer', 'admin'].includes(user?.role) ? user.role : 'seeker';
const staff = user => role(user) !== 'seeker';
const owned = user => role(user) === 'admin' ? {} : { owner: user.id };
const fail = (status, message) => Object.assign(new Error(message), { status, applicationError: true });
const object = (value, keys) => value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).every(key => keys.includes(key));
function text(value, min, max) {
  return typeof value === 'string' && value.trim().length >= min && value.length <= max && !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value);
}
const id = value => typeof value === 'string' && /^[a-f\d]{24}$/i.test(value);
function key() {
  const raw = process.env.APPLICATION_DATA_KEY || '';
  const decoded = Buffer.from(raw, 'base64');
  if (decoded.length !== 32 || decoded.toString('base64') !== raw) throw fail(503, 'Private application storage is not configured. Contact the administrator.');
  return decoded;
}
function encrypt(value) {
  const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return [iv.toString('base64'), cipher.getAuthTag().toString('base64'), data.toString('base64')].join('.');
}
function decrypt(value) {
  const [iv, tag, data] = value.split('.');
  const decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8'));
}
function vacancyInput(data, user) {
  if (!object(data, ['title', 'employer', 'location', 'description', 'requirements', 'employmentType', 'deadline', 'status']) || !text(data.title, 2, 120) || !text(data.employer, 2, 120) || !text(data.location, 2, 150) || !text(data.description, 20, 12000) || !text(data.requirements, 10, 6000) || !types.includes(data.employmentType) || !['active', 'closed'].includes(data.status) || typeof data.deadline !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(data.deadline) || !Number.isFinite(Date.parse(data.deadline))) throw fail(422, 'Enter all vacancy fields, a valid deadline and employment type.');
  if (data.status === 'active' && Date.parse(data.deadline) <= Date.now()) throw fail(422, 'Active vacancies need a future application deadline.');
  if (new Date(data.deadline).toISOString() !== data.deadline) throw fail(422, 'Use a valid calendar date for the deadline.');
  if (role(user) === 'employer' && (!user.employerName || data.employer.trim() !== user.employerName)) throw fail(403, 'Use your verified employer name.');
  return { ...Object.fromEntries(['title', 'employer', 'location', 'description', 'requirements', 'employmentType', 'status'].map(field => [field, data[field].trim()])), deadline: new Date(data.deadline) };
}
function publicVacancy(v) {
  return {
    _id: String(v._id),
    ...Object.fromEntries(['title', 'employer', 'location', 'description', 'requirements', 'employmentType', 'deadline', 'status', 'createdAt'].map(field => [field, v[field]])),
    ...(v.demoSeedKey ? { demo: true, experienceLevel: v.experienceLevel, responsibilities: v.responsibilities, skills: v.skills } : {}),
    source: 'risetogether',
  };
}
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const signingKey = () => createHmac('sha256', process.env.JWT_SECRET).update('risetogether:application-review:v1').digest();
function signReview(user, snapshot) { return jwt.sign({ digest: digest(snapshot) }, signingKey(), { subject: String(user.id), audience: 'application-review', issuer: 'RiseTogether', expiresIn: '15m', algorithm: 'HS256' }); }
function verifyReview(token, user, snapshot) {
  try { const value = jwt.verify(token, signingKey(), { algorithms: ['HS256'], audience: 'application-review', issuer: 'RiseTogether' }); if (value.sub !== String(user.id) || value.digest !== digest(snapshot)) throw new Error(); }
  catch { throw fail(409, 'Application details changed or the review expired. Review your application again.'); }
}
module.exports = { statuses, types, role, staff, owned, fail, object, text, id, key, encrypt, decrypt, vacancyInput, publicVacancy, signReview, verifyReview };
