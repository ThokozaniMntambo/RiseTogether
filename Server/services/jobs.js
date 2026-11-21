const demo = require('./demoJobs');
const { createAdzuna } = require('./adzuna');
const live = createAdzuna();
function mode() { const value = process.env.JOBS_PROVIDER || 'adzuna'; if (!['demo', 'adzuna'].includes(value)) throw Object.assign(new Error('JOBS_PROVIDER must be adzuna or demo.'), { status: 503 }); return value; }
async function search(filters = {}) {
  const provider = mode();
  if (provider === 'adzuna') return live.search(filters);
  const jobs = demo.search(filters);
  return { mode: provider, jobs, options: demo.options, page: 1, total: jobs.length, hasMore: false };
}
function get(id) { return mode() === 'demo' ? demo.jobs.find(job => job.id === id) : live.get(id); }
module.exports = { search, get, mode };
