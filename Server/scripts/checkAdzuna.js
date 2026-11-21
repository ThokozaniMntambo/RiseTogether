// Exactly one live search request; never print credentials, request URLs or raw errors.
require('dotenv').config({ path: require('node:path').join(__dirname, '../.env'), quiet: true });
const { createAdzuna } = require('../services/adzuna');
createAdzuna().search({ q: 'Software Developer', location: 'Johannesburg' }).then(data => {
  console.log(JSON.stringify({ provider: data.mode, total: data.total, returned: data.jobs.length, validApplicationLinks: data.jobs.every(job => !!job.applicationUrl), fields: data.jobs[0] ? Object.keys(data.jobs[0]) : [] }, null, 2));
}).catch(error => { console.error(error.message); process.exitCode = 1; });
