import { externalApplicationLink } from './applicationForm'
import { Link } from 'react-router-dom'
import { useEffect, useRef, useState } from 'react'
import { Bookmark, BriefcaseBusiness, MapPin, Search } from 'lucide-react'
import { api, errorMessage, useAuth } from './auth'
import './JobSearch.css'

type Job = { id: string; title: string; company: string; location: string; employmentType: string; experienceLevel: string; skills: string[]; summary: string; description: string; qualifications: string[]; source: string; applicationUrl: string | null; publishedAt?: string | null; salaryMin?: number | null; salaryMax?: number | null; salaryPredicted?: boolean }
type Filters = { q: string; location: string; employmentType: string; experienceLevel: string }
const empty: Filters = { q: '', location: '', employmentType: '', experienceLevel: '' }
const labels = { location: 'Location', employmentType: 'Employment type', experienceLevel: 'Experience level' }
function applicationLink(job: Job) { return job.source === 'adzuna' ? externalApplicationLink(job.applicationUrl) : null }

function salary(job: Job) {
  const values = [job.salaryMin, job.salaryMax].filter((value): value is number => typeof value === 'number')
  return values.length ? `${job.salaryPredicted ? 'Estimated salary' : 'Salary'}: ${values.map(value => new Intl.NumberFormat('en-ZA', { style: 'currency', currency: 'ZAR', maximumFractionDigits: 0 }).format(value)).join(' - ')}` : 'Salary not supplied'
}
export default function JobSearch() {
  const { user } = useAuth()
  const [filters, setFilters] = useState<Filters>(empty), [jobs, setJobs] = useState<Job[]>([])
  const [options, setOptions] = useState<Record<string, string[]>>({}), [saved, setSaved] = useState<string[]>([])
  const [loading, setLoading] = useState(true), [error, setError] = useState(''), [savedError, setSavedError] = useState('')
  const [savedReady, setSavedReady] = useState(false), [saving, setSaving] = useState(false), [onlySaved, setOnlySaved] = useState(false)
  const [selected, setSelected] = useState<Job | null>(null), [retry, setRetry] = useState(0), [notice, setNotice] = useState('')
  const [mode, setMode] = useState(''), [page, setPage] = useState(1), [hasMore, setHasMore] = useState(false), [total, setTotal] = useState(0)
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    let active = true; const controller = new AbortController(); setLoading(true); setError('')
    const timer = setTimeout(() => { api.get('/jobs', { signal: controller.signal, params: { ...filters, page, ...(onlySaved ? { saved: '1' } : {}) } }).then(({ data }) => { if (active) { setJobs(data.jobs); setOptions(data.options); setMode(data.mode); setHasMore(data.hasMore); setTotal(data.total) } }).catch(e => { if (active) setError(errorMessage(e)) }).finally(() => { if (active) setLoading(false) }) }, 200)
    return () => { active = false; controller.abort(); clearTimeout(timer) }
  }, [filters, retry, page, onlySaved])
  useEffect(() => {
    let active = true; setSavedReady(false); setSavedError('')
    api.get('/jobs/saved').then(({ data }) => { if (active) { setSaved(data.jobIds); setSavedReady(true) } }).catch(e => { if (active) setSavedError(errorMessage(e)) })
    return () => { active = false }
  }, [retry])
  useEffect(() => { if (selected) dialog.current?.showModal(); else dialog.current?.close() }, [selected])
  async function toggle(job: Job) {
    if (saving) return
    setSaving(true); setSavedError(''); setNotice('')
    const exists = saved.includes(job.id)
    try {
      if (exists) await api.delete(`/jobs/saved/${job.id}`); else await api.put(`/jobs/saved/${job.id}`)
      setSaved(current => exists ? current.filter(id => id !== job.id) : [...current, job.id]); if (onlySaved && exists) setJobs(current => current.filter(item => item.id !== job.id)); setNotice(exists ? 'Job removed from your saved list.' : 'Job saved to your account.')
    } catch (e) { setSavedError(errorMessage(e)) } finally { setSaving(false) }
  }
  async function track(job: Job) {
    if (saving) return
    setSaving(true); setSavedError(''); setNotice('')
    try { await api.post('/applications/external', { jobId: job.id }); setNotice('Opportunity tracked. No external application has been submitted or verified by RiseTogether.') }
    catch (e) { setSavedError(errorMessage(e)) } finally { setSaving(false) }
  }
  const visible = onlySaved ? jobs.filter(job => saved.includes(job.id)) : jobs
  const saveButton = (job: Job) => <button className="job-secondary" disabled={!savedReady || saving} aria-pressed={saved.includes(job.id)} onClick={() => void toggle(job)}><Bookmark size={16}/>{saved.includes(job.id) ? 'Remove saved job' : 'Save job'}</button>
  const application = selected ? applicationLink(selected) : null
  return <section className="jobs-page"><span className="eyebrow">EXPLORE YOUR NEXT STEP</span><h1 className="page-title">Job Search</h1><p className="page-subtitle">Explore technology roles for South African students and graduates.</p>
    <div className="jobs-application-nav">{!user?.demo && <Link className="job-secondary" to="/dashboard/hosted-jobs">Apply Directly: hosted vacancies</Link>}<Link className="job-secondary" to="/dashboard/my-applications">My Applications</Link></div>
    <aside className="jobs-demo"><BriefcaseBusiness size={24}/><div><strong>{mode === 'demo' ? 'Demonstration mode - fictional sample jobs' : mode === 'adzuna' ? 'South African vacancies provided by Adzuna' : 'Connecting to job search'}</strong><p>{mode === 'demo' ? 'All 18 listings and company names are fictional. Applications are unavailable.' : 'Live listings can change or expire. Adzuna supplies description excerpts; follow the application link for full details.'}</p>{mode === 'adzuna' && <a href="https://www.adzuna.co.za" target="_blank" rel="noopener noreferrer">Jobs by Adzuna</a>}</div></aside>
    {mode === 'adzuna' && <p className="jobs-status">Experience filters add graduate, junior or intern keywords; Adzuna does not supply a structured experience level. Saved listings are snapshots and may have expired.</p>}
    <div className="jobs-filters"><label className="jobs-keyword" htmlFor="jobs-keyword"><Search size={17}/>Job title, company or keyword<input id="jobs-keyword" type="search" maxLength={200} placeholder="Try Python, analyst or cloud" value={filters.q} onChange={e => { setPage(1); setFilters({ ...filters, q: e.target.value }) }}/></label>
      {(Object.keys(labels) as (keyof typeof labels)[]).map(key => <label key={key} htmlFor={`jobs-${key}`}>{labels[key]}<select id={`jobs-${key}`} value={filters[key]} onChange={e => { setPage(1); setFilters({ ...filters, [key]: e.target.value }) }}><option value="">All {labels[key].toLowerCase()}s</option>{options[key]?.map(value => <option key={value}>{value}</option>)}</select></label>)}
    </div>
    <div className="jobs-toolbar"><label><input type="checkbox" checked={onlySaved} disabled={!savedReady} onChange={e => { setPage(1); setOnlySaved(e.target.checked) }}/> Saved jobs ({saved.length})</label><button className="job-secondary" onClick={() => { setFilters(empty); setPage(1); setOnlySaved(false) }}>Clear filters</button></div>
    {savedError && <div className="error" role="alert">Saved jobs: {savedError} <button onClick={() => setRetry(n => n + 1)}>Retry</button></div>}<p className="jobs-status" role="status">{notice}</p>
    {loading ? <p role="status">Loading jobs...</p> : error ? <div className="error" role="alert">{error} <button onClick={() => setRetry(n => n + 1)}>Try again</button></div> : <><p className="jobs-count" role="status">{visible.length} {visible.length === 1 ? 'job' : 'jobs'} found{onlySaved ? ' in your saved list' : mode === 'adzuna' ? ` on page ${page} (${total} provider matches)` : ''}</p>{visible.length ? <div className="jobs-grid">{visible.map(job => <article className="job-card" key={job.id}><span className="badge">{job.source === 'demo' ? 'Fictional demo listing' : 'Adzuna vacancy'}</span><h2><button onClick={() => setSelected(job)}>{job.title}</button></h2><p className="job-company">{job.company || 'Company not supplied'}</p><p className="job-meta"><MapPin size={15}/>{job.location || 'Location not supplied'}  |  {job.employmentType || 'Employment type not supplied'}  |  {job.experienceLevel}</p><p>{job.summary}</p><ul className="job-skills" aria-label="Required skills">{job.skills.map(skill => <li key={skill}>{skill}</li>)}</ul>{job.source === 'demo' ? <p className="job-unavailable">Demo listing - applications unavailable</p> : <p>{salary(job)}{job.publishedAt && <> | Published {new Date(job.publishedAt).toLocaleDateString('en-ZA')}</>}</p>}<div className="job-actions"><button className="btn" onClick={() => setSelected(job)}>View details</button>{saveButton(job)}</div></article>)}</div> : <div className="jobs-empty"><Search size={30}/><h2>{onlySaved ? 'No saved jobs match these filters' : 'No jobs match your search'}</h2><p>Try a broader keyword or clear your filters.{onlySaved ? ' Save a job from all listings to find it here.' : ''}</p></div>}</>}
    {!loading && !error && !onlySaved && mode === 'adzuna' && <nav className="jobs-toolbar" aria-label="Job results pages"><button className="job-secondary" disabled={page === 1} onClick={() => setPage(n => n - 1)}>Previous page</button><span>Page {page}</span><button className="job-secondary" disabled={!hasMore || page >= 999} onClick={() => setPage(n => n + 1)}>Next page</button></nav>}
    <dialog ref={dialog} className="job-dialog" aria-labelledby="job-detail-title" onCancel={() => setSelected(null)} onClose={() => setSelected(null)}>{selected && <><div className="job-actions"><span className="badge">{selected.source === 'demo' ? 'Fictional demo listing' : 'Adzuna vacancy'}</span><button className="job-secondary" autoFocus onClick={() => setSelected(null)}>Close details</button></div><h2 id="job-detail-title">{selected.title}</h2><p className="job-company">{selected.company || 'Company not supplied'}</p><p>{selected.location || 'Location not supplied'}  |  {selected.employmentType || 'Employment type not supplied'}  |  {selected.experienceLevel}</p><h3>About this role</h3><p>{selected.description}</p>{selected.source === 'adzuna' && <p>{salary(selected)}{selected.publishedAt && <> | Published {new Date(selected.publishedAt).toLocaleDateString('en-ZA')}</>}</p>}{selected.qualifications.length > 0 && <h3>Qualifications</h3>}<ul>{selected.qualifications.map(item => <li key={item}>{item}</li>)}</ul>{selected.skills.length > 0 && <h3>Required skills</h3>}<ul className="job-skills">{selected.skills.map(skill => <li key={skill}>{skill}</li>)}</ul>{application ? <a className="btn" href={application} target="_blank" rel="noopener noreferrer">Apply on Employer Website</a> : <p className="job-unavailable">Demo listing  -  applications unavailable</p>}{application && <><p className="job-unavailable">Apply Externally via Adzuna. RiseTogether cannot verify submission on the employer website.</p><button className="job-secondary" disabled={saving} onClick={() => void track(selected)}>Track opportunity</button></>}{saveButton(selected)}{savedError && <p role="alert">{savedError}</p>}<p role="status">{notice}</p></>}</dialog>
  </section>
}
