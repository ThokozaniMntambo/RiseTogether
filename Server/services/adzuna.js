const TTL = 60_000;
const options = { location: ['Johannesburg', 'Pretoria', 'Cape Town', 'Durban'], employmentType: ['Full-time', 'Part-time', 'Permanent', 'Contract'], experienceLevel: ['Graduate', 'Entry-level', 'Student / Intern'] };
function fail(message, status = 503) { return Object.assign(new Error(message), { status, jobsError: true }); }
function text(value, max = 12000) { return typeof value === 'string' ? value.replace(/<[^>]*>/g, '').trim().slice(0, max) : ''; }
function safeUrl(value) {
  try { const url = new URL(value); return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password && !url.port && !url.searchParams.has('app_key') && /(^|\.)adzuna\.(co\.za|com|co\.uk)$/.test(url.hostname) ? url.href : null; } catch { return null; }
}
function normalize(raw) {
  if (!raw || typeof raw !== 'object' || !/^[a-zA-Z0-9_-]{1,100}$/.test(String(raw.id ?? ''))) return null;
  const title = text(raw.title, 300), applicationUrl = safeUrl(raw.redirect_url);
  if (!title || !applicationUrl) return null;
  const money = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
  return { id: `adzuna-${raw.id}`, source: 'adzuna', title, company: text(raw.company?.display_name, 300), location: text(raw.location?.display_name, 500),
    employmentType: [({ full_time: 'Full-time', part_time: 'Part-time' })[raw.contract_time], ({ permanent: 'Permanent', contract: 'Contract' })[raw.contract_type]].filter(Boolean).join(' / '),
    experienceLevel: '', skills: [], qualifications: [], description: text(raw.description), summary: text(raw.description, 300), applicationUrl,
    publishedAt: typeof raw.created === 'string' && Number.isFinite(Date.parse(raw.created)) ? new Date(raw.created).toISOString() : null,
    salaryMin: money(raw.salary_min), salaryMax: money(raw.salary_max), salaryPredicted: String(raw.salary_is_predicted) === '1' };
}
function createAdzuna({ fetchImpl = (...args) => fetch(...args), timeoutMs = 8000, now = Date.now } = {}) {
  const cache = new Map(), records = new Map(), pending = new Map();
  let cooldown = 0;
  function get(id) { const item = records.get(id); return item && item.expires > now() ? item.job : undefined; }
  async function search(filters = {}) {
    const appId = process.env.ADZUNA_APP_ID, appKey = process.env.ADZUNA_APP_KEY;
    if (!appId || !appKey) throw fail('Live job search is not configured. Add ADZUNA_APP_ID and ADZUNA_APP_KEY to Server/.env and restart the server.');
    const page = Number(filters.page || 1), params = new URLSearchParams({ app_id: appId, app_key: appKey, results_per_page: '12', 'content-type': 'application/json' });
    const experience = { Graduate: 'graduate', 'Entry-level': 'junior', 'Student / Intern': 'intern' }[filters.experienceLevel];
    if (filters.q || experience) params.set('what', [filters.q, experience].filter(Boolean).join(' '));
    if (filters.location) params.set('where', filters.location);
    const type = { 'Full-time': 'full_time', 'Part-time': 'part_time', Permanent: 'permanent', Contract: 'contract' }[filters.employmentType];
    if (type) params.set(type, '1');
    const key = JSON.stringify([page, filters.q || '', filters.location || '', type, experience]);
    const hit = cache.get(key); if (hit && hit.expires > now()) return hit.data;
    if (cooldown > now()) throw fail('Adzuna is limiting requests. Please wait one minute and retry.', 429);
    if (pending.has(key)) return pending.get(key);
    const operation = (async () => {
      const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetchImpl(`https://api.adzuna.com/v1/api/jobs/za/search/${page}?${params}`, { signal: controller.signal, redirect: 'error', headers: { Accept: 'application/json' } });
        if (response.status === 429) { cooldown = now() + TTL; throw fail('Adzuna is limiting requests. Please wait one minute and retry.', 429); }
        if (!response.ok) throw fail('Adzuna job search is unavailable. Please retry shortly.');
        const body = await response.json();
        if (!body || !Array.isArray(body.results) || body.results.length > 50 || !Number.isSafeInteger(body.count) || body.count < 0) throw fail('Adzuna returned an invalid response. Please retry.');
        const jobs = body.results.map(normalize).filter(Boolean);
        for (const job of jobs) { records.delete(job.id); records.set(job.id, { job, expires: now() + 30 * TTL }); }
        while (records.size > 1000) records.delete(records.keys().next().value);
        const data = { mode: 'adzuna', jobs, options, page, total: body.count, hasMore: page * 12 < body.count, attribution: 'Jobs provided by Adzuna' };
        cache.set(key, { data, expires: now() + TTL }); while (cache.size > 100) cache.delete(cache.keys().next().value);
        return data;
      } catch (error) {
        if (error.jobsError) throw error;
        throw fail(controller.signal.aborted ? 'Adzuna job search timed out. Please retry.' : 'Unable to reach Adzuna job search. Please retry.');
      } finally { clearTimeout(timer); }
    })();
    pending.set(key, operation); try { return await operation; } finally { pending.delete(key); }
  }
  return { search, get };
}
module.exports = { createAdzuna, normalize, safeUrl, options };
