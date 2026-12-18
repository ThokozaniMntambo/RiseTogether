import CvUpload from './CvUpload'
import { cvDocumentName } from './cvUploadPolicy'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { CheckCircle2, ExternalLink, FileText, MapPin, ShieldCheck } from 'lucide-react'
import { api, errorMessage, useAuth } from './auth'
import './Applications.css'
import { canRecruit, externalApplicationLink } from './applicationForm'

type Vacancy = { _id: string; title: string; employer: string; location: string; description: string; requirements: string; employmentType: string; deadline: string; status: 'active' | 'closed'; demo?: boolean; skills?: string[]; responsibilities?: string[]; experienceLevel?: string; createdAt?: string }
type Cv = { _id: string; name: string }
type Summary = { _id: string; title: string; employer: string; location?: string; applicationType: 'Internal'; vacancy: string; reference: string; status: string; createdAt: string }
type Details = { vacancy: Vacancy; applicant: { name: string; email: string; profile: Record<string, string> }; cv: { name: string; text: string } | null; coverLetter: string }
type FullApplication = Summary & { details: Details; history: { status: string; at: string }[] }
type External = { _id: string; title: string; employer: string; applicationUrl: string | null; createdAt: string; status: string }
const statuses = ['Submitted', 'In Review', 'Interview', 'Rejected', 'Offer']
const employmentTypes = ['Full-time', 'Part-time', 'Permanent', 'Contract', 'Internship', 'Graduate Programme']
const date = (value: string) => new Date(value).toLocaleString()
const open = (vacancy: Vacancy) => vacancy.status === 'active' && new Date(vacancy.deadline).getTime() > Date.now()

function ApplicationDetails({ details }: { details: Details }) {
  return <div className="application-snapshot"><h3>{details.vacancy.title}</h3><p>{details.vacancy.employer} · {details.vacancy.location}</p><h3>Applicant and saved profile</h3><p>{details.applicant.name}<br/>{details.applicant.email}</p><dl>{Object.entries(details.applicant.profile).filter(([, value]) => typeof value === 'string' && value).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>{details.cv ? <details><summary>CV: {details.cv.name}</summary><pre>{details.cv.text}</pre></details> : <p>No CV attached.</p>}<h3>Cover letter</h3><p className="application-text">{details.coverLetter || 'No cover letter provided.'}</p></div>
}

export function HostedJobs() {
  const [vacancies, setVacancies] = useState<Vacancy[]>([]), [error, setError] = useState(''), [loading, setLoading] = useState(true)
  useEffect(() => { let active = true; api.get('/opportunities').then(({ data }) => { if (active) setVacancies(data.vacancies) }).catch(e => { if (active) setError(errorMessage(e)) }).finally(() => { if (active) setLoading(false) }); return () => { active = false } }, [])
  const samples = vacancies.filter(vacancy => vacancy.demo)
  const liveVacancies = vacancies.filter(vacancy => !vacancy.demo)
  const mixed = samples.length > 0 && liveVacancies.length > 0
  return <section className="applications-page"><span className="eyebrow">A DIRECT CONNECTION</span><h1 className="page-title">RiseTogether vacancies</h1>
    {samples.length > 0 && <p className="hosted-sample-note"><strong>Sample listings for demonstration.</strong> {mixed ? 'The Sample vacancies section contains fictional roles for practice only.' : 'All vacancies shown here are fictional and for practice only.'}</p>}
    <p>Apply directly inside RiseTogether.</p><div className="application-links"><Link to="/dashboard/my-applications">My Applications</Link><Link to="/dashboard/job-search">Explore external Adzuna vacancies</Link></div>
    <aside className="application-notice"><ShieldCheck aria-hidden="true"/><p><strong>Apply Directly</strong> — your application is received and stored inside RiseTogether. These vacancies are separate from Adzuna listings.</p></aside>
    {error && <p className="error" role="alert">{error}</p>}{loading && <p role="status">Loading vacancies…</p>}{!loading && !error && !vacancies.length && <div className="application-panel"><h2>No hosted vacancies yet</h2><p>Verified employers can publish opportunities here. You can still explore and track external vacancies.</p></div>}
    {liveVacancies.length > 0 && <section aria-label="Employer vacancies">{mixed && <h2>Employer vacancies</h2>}<HostedVacancyCards vacancies={liveVacancies}/></section>}
    {samples.length > 0 && <section aria-label="Sample vacancies">{mixed && <h2>Sample vacancies</h2>}<HostedVacancyCards vacancies={samples}/></section>}
    <p className="application-muted">Showing up to 100 current hosted vacancies. Times use your browser’s timezone.</p>
  </section>
}

function HostedVacancyCards({ vacancies }: { vacancies: Vacancy[] }) {
  return <div className="applications-grid hosted-vacancy-grid">
    {vacancies.map(vacancy => <article className="application-panel" key={vacancy._id}>
      <h2>{vacancy.title}</h2>
      <p><strong>{vacancy.employer}</strong></p>
      <p><MapPin size={15} aria-hidden="true"/> {vacancy.location} · {vacancy.employmentType}</p>
      <p>Deadline: {date(vacancy.deadline)}</p>
      <p className="application-excerpt">{vacancy.description}</p>
      {Boolean(vacancy.skills?.length) && <ul className="job-skills" aria-label="Required skills">{vacancy.skills?.map(skill => <li key={skill}>{skill}</li>)}</ul>}
      <div className="application-actions">
        <Link className="job-secondary" to={`/dashboard/hosted-jobs/${vacancy._id}`}>View Details</Link>
        <Link className="btn" to={`/dashboard/hosted-jobs/${vacancy._id}?apply=1`}>Apply Now</Link>
      </div>
    </article>)}
  </div>
}

export function HostedVacancy() { const { id } = useParams(); return <HostedVacancyForm key={id} id={id}/> }
function HostedVacancyForm({ id }: { id?: string }) {
  const { user } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()
  const showForm = searchParams.get('apply') === '1'
  const [vacancy, setVacancy] = useState<Vacancy | null>(null), [cvs, setCvs] = useState<Cv[]>([]), [cvId, setCvId] = useState('')
  const [cvName, setCvName] = useState(''), [cvText, setCvText] = useState(''), [coverLetter, setCoverLetter] = useState(''), [uploadBusy, setUploadBusy] = useState(false)
  const [review, setReview] = useState<{ details: Details; reviewToken: string } | null>(null), [submitted, setSubmitted] = useState<Summary | null>(null)
  const [busy, setBusy] = useState(false), [loading, setLoading] = useState(true), [error, setError] = useState(''), [consent, setConsent] = useState(false)
  const lock = useRef(false), reviewHeading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    let active = true
    Promise.all([api.get(`/opportunities/${id}`), api.get('/cvs')]).then(([job, saved]) => { if (active) { setVacancy(job.data.vacancy); setCvs(saved.data.cvs); setCvId(saved.data.cvs[0]?._id || 'none') } }).catch(e => { if (active) setError(errorMessage(e)) }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [id])
  useEffect(() => { if (review || submitted) reviewHeading.current?.focus() }, [review, submitted])
  async function prepare(event: FormEvent) {
    event.preventDefault(); if (lock.current || uploadBusy) return; lock.current = true; setBusy(true); setError('')
    try {
      let selected = cvId
      if (!selected) { const { data } = await api.post('/cvs', { name: cvName, text: cvText }); selected = data.cv._id; setCvs(current => [data.cv, ...current]); setCvId(selected); setCvText(''); setCvName('') }
      const { data } = await api.post('/applications/preview', { vacancyId: id, cvId: selected === 'none' ? '' : selected, coverLetter })
      setReview(data); setConsent(false)
    } catch (e) { setError(errorMessage(e)) } finally { lock.current = false; setBusy(false) }
  }
  async function submit() {
    if (!review || !consent || lock.current) return
    lock.current = true; setBusy(true); setError('')
    try { const { data } = await api.post('/applications', { vacancyId: id, cvId: cvId === 'none' ? '' : cvId, coverLetter, reviewToken: review.reviewToken }); setSubmitted(data.application); setReview(null) } catch (e) { setError(errorMessage(e)); setReview(null) } finally { lock.current = false; setBusy(false) }
  }
  if (loading) return <p role="status">Loading vacancy…</p>
  return <section className="applications-page"><Link to="/dashboard/hosted-jobs">← Hosted vacancies</Link>{error && <p className="error" role="alert">{error}</p>}{vacancy && <>
    <span className="application-badge">{vacancy.demo ? 'DEMO VACANCY' : 'RiseTogether hosted'}</span><h1 className="page-title">{vacancy.title}</h1><p>{vacancy.employer} · {vacancy.location} · {vacancy.employmentType}</p><p>Application deadline: {date(vacancy.deadline)} · {open(vacancy) ? 'Open for applications' : 'Closed'}</p>
    {vacancy.demo && <p className="application-notice">Fictional vacancy for practice. Use sample information only. This listing does not represent a real hiring opportunity.</p>}
    {submitted ? <section className="application-panel application-confirmation"><CheckCircle2 aria-hidden="true"/><h2 ref={reviewHeading} tabIndex={-1}>Application Submitted Successfully</h2><p>RiseTogether received your application for {submitted.employer}.</p><p>Reference: <strong>{submitted.reference}</strong></p><p>Status: {submitted.status}</p><Link className="btn" to="/dashboard/my-applications">Track your application</Link></section> : review ? <section className="application-panel"><h2 ref={reviewHeading} tabIndex={-1}>Review your application</h2><p>Check your information and any attachments below. They will be shared with the authorized vacancy owner and administrators.</p><ApplicationDetails details={review.details}/><label className="application-consent"><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)}/>I have reviewed this application and consent to sharing it for this vacancy.</label><div className="application-actions"><button className="btn" disabled={busy || !consent} onClick={() => void submit()}>{busy ? 'Submitting…' : 'Submit application'}</button><button className="job-secondary" disabled={busy} onClick={() => { setReview(null); setError('') }}>Back to edit</button></div></section> : <>
      <article className="application-panel">{vacancy.experienceLevel && <p>Experience: {vacancy.experienceLevel}</p>}{vacancy.createdAt && <p>Posted: {date(vacancy.createdAt)}</p>}<h2>About the role</h2><p className="application-text">{vacancy.description}</p>{Boolean(vacancy.responsibilities?.length) && <><h2>Key responsibilities</h2><ul>{vacancy.responsibilities?.map(item => <li key={item}>{item}</li>)}</ul></>}<h2>Required qualifications</h2><p className="application-text">{vacancy.requirements}</p>{Boolean(vacancy.skills?.length) && <><h2>Technical skills</h2><ul className="job-skills">{vacancy.skills?.map(skill => <li key={skill}>{skill}</li>)}</ul></>}</article>
      {open(vacancy) ? !showForm ? <button className="btn" type="button" onClick={() => setSearchParams({ apply: '1' }, { replace: true })}>Apply Now</button> : <form className="application-panel application-form" onSubmit={prepare}><h2>Apply for this vacancy</h2><p>{vacancy.title} · {vacancy.employer}</p><label htmlFor="application-name">Full name<input id="application-name" value={user?.name ?? ''} readOnly autoComplete="name"/></label><label htmlFor="application-email">Email address<input id="application-email" value={user?.email ?? ''} type="email" readOnly autoComplete="email"/></label><p>Any saved career profile will also be included for review.</p><Link to="/dashboard/profile">Review your career profile</Link>
        <label htmlFor="application-cv">CV (optional)<select id="application-cv" value={cvId} disabled={busy || uploadBusy} onChange={e => setCvId(e.target.value)}><option value="none">Apply without a CV</option><option value="">Upload or paste a new CV</option>{cvs.map(cv => <option key={cv._id} value={cv._id}>{cv.name}</option>)}</select></label>
        {!cvId && <><label htmlFor="application-cv-name">CV name<input id="application-cv-name" minLength={2} maxLength={80} required value={cvName} disabled={busy || uploadBusy} onChange={e => setCvName(e.target.value)}/></label><CvUpload inputId="application-cv-file" disabled={busy} onBusyChange={setUploadBusy} onExtracted={document => { setCvText(document.text); setCvName(cvDocumentName(document.filename)); setError('') }}/><p className="application-muted">Review and edit the extracted CV content before saving it for this application.</p><label htmlFor="application-cv-text">Editable CV preview (100–32,000 characters; upload or paste)<textarea id="application-cv-text" required minLength={100} maxLength={32000} rows={8} disabled={busy || uploadBusy} value={cvText} onChange={e => setCvText(e.target.value)}/></label></>}
        <p className="application-muted">If you upload or paste a CV, reviewing the application saves that CV privately for reuse. It is shared with the employer only after you consent and submit. PDF, DOCX and TXT uploads are extracted privately; original files are discarded. You can delete saved CVs from My Applications; already submitted snapshots remain with the employer.</p>
        <label htmlFor="application-cover">Cover letter (optional)<textarea id="application-cover" maxLength={8000} rows={6} value={coverLetter} disabled={busy} onChange={e => setCoverLetter(e.target.value)}/></label><button className="btn" disabled={busy || uploadBusy}>{busy ? 'Preparing review…' : 'Review application'}</button>
      </form> : <p className="application-notice">Applications are closed for this vacancy.</p>}
    </>}
  </>}</section>
}

function ApplicationRecord({ application }: { application: FullApplication }) {
  return <section className="application-panel" aria-label="Application details"><h2>Application {application.reference}</h2><p><strong>{application.status}</strong> · Submitted {date(application.createdAt)}</p><ApplicationDetails details={application.details}/><h3>Status history</h3><ol>{application.history.map((event, i) => <li key={i}>{event.status} · {date(event.at)}</li>)}</ol></section>
}

export function MyApplications() {
  const { user } = useAuth()
  const [items, setItems] = useState<Summary[]>([]), [external, setExternal] = useState<External[]>([]), [cvs, setCvs] = useState<Cv[]>([]), [selected, setSelected] = useState<FullApplication | null>(null)
  const [error, setError] = useState(''), [loading, setLoading] = useState(true), [busy, setBusy] = useState(false)
  useEffect(() => { let active = true; Promise.all([api.get('/applications'), api.get('/applications/external/list'), api.get('/cvs')]).then(([direct, tracked, saved]) => { if (active) { setItems(direct.data.applications); setExternal(tracked.data.opportunities); setCvs(saved.data.cvs) } }).catch(e => { if (active) setError(errorMessage(e)) }).finally(() => { if (active) setLoading(false) }); return () => { active = false } }, [])
  async function view(id: string) { setBusy(true); setError(''); try { setSelected((await api.get(`/applications/${id}`)).data.application) } catch (e) { setError(errorMessage(e)) } finally { setBusy(false) } }
  async function removeCv(id: string) { setBusy(true); setError(''); try { await api.delete(`/cvs/${id}`); setCvs(current => current.filter(cv => cv._id !== id)) } catch (e) { setError(errorMessage(e)) } finally { setBusy(false) } }
  return <section className="applications-page"><span className="eyebrow">EVERY OPPORTUNITY, ONE PLACE</span><h1 className="page-title">My Applications</h1><p>Track applications received by RiseTogether and keep external opportunities in view.</p><div className="application-links">{user?.demo ? <p>Fictional applications only. Submissions are disabled.</p> : <Link to="/dashboard/hosted-jobs">Find hosted vacancies</Link>}<Link to="/dashboard/job-search">Search external jobs</Link></div>{error && <p className="error" role="alert">{error}</p>}{loading && <p role="status">Loading your applications…</p>}
    <h2>Direct applications</h2>{!loading && !items.length && <p>No direct applications yet. Apply to a hosted vacancy to receive a reference.</p>}<div className="applications-grid">{items.map(item => <article className="application-panel" key={item._id}><span className="application-badge">{item.status} · {item.applicationType}</span><h3>{item.title}</h3><p>{item.employer}{item.location && <> · {item.location}</>}</p><p>Applied: {date(item.createdAt)}</p><p>Reference: <strong>{item.reference}</strong></p><button className="job-secondary" disabled={busy} onClick={() => void view(item._id)}>View application</button></article>)}</div>
    {selected && <><button className="job-secondary" onClick={() => setSelected(null)}>Hide application details</button><ApplicationRecord application={selected}/></>}
    <h2>External opportunity tracker</h2><p className="application-muted">Tracking does not submit an application. RiseTogether cannot confirm submissions or employer status on external websites.</p>{!loading && !external.length && <p>No external opportunities tracked. Use Track opportunity in Adzuna job details.</p>}<div className="applications-grid">{external.map(item => <article className="application-panel" key={item._id}><span className="application-badge">Apply Externally</span><h3>{item.title}</h3><p>{item.employer}</p><p>{item.status}</p><p>Tracked: {date(item.createdAt)}</p>{externalApplicationLink(item.applicationUrl) && <a className="btn" href={externalApplicationLink(item.applicationUrl) || undefined} target="_blank" rel="noopener noreferrer">Apply on Employer Website <ExternalLink size={15}/></a>}</article>)}</div>
    {!user?.demo && <details className="application-panel"><summary><FileText size={16} aria-hidden="true"/> Your private saved CVs</summary><p>Deleting a reusable CV does not delete snapshots already submitted for a vacancy.</p>{cvs.map(cv => <div className="application-actions" key={cv._id}><span>{cv.name}</span><button className="job-secondary" disabled={busy} onClick={() => void removeCv(cv._id)}>Delete saved CV</button></div>)}{!cvs.length && <p>No CVs saved yet.</p>}</details>}<p className="application-muted">Showing the latest 100 applications and tracked opportunities.</p>
  </section>
}

export function RecruitmentPage() { const { user } = useAuth(); return canRecruit(user?.role) ? <RecruitmentWorkspace/> : <section className="applications-page"><h1>Employer access required</h1><p>Only verified employers and administrators may manage vacancies or applications.</p><Link to="/dashboard/hosted-jobs">Explore hosted vacancies</Link></section> }
const blankVacancy = { title: '', employer: '', location: '', description: '', requirements: '', employmentType: 'Full-time', deadline: '', status: 'active' as 'active' | 'closed' }
function RecruitmentWorkspace() {
  const { user } = useAuth()
  const [vacancies, setVacancies] = useState<Vacancy[]>([]), [items, setItems] = useState<Summary[]>([]), [selected, setSelected] = useState<FullApplication | null>(null)
  const [form, setForm] = useState({ ...blankVacancy, employer: user?.employerName || '' }), [editing, setEditing] = useState(''), [error, setError] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false)
  useEffect(() => { let active = true; Promise.all([api.get('/recruitment/vacancies'), api.get('/recruitment/applications')]).then(([jobs, applicants]) => { if (active) { setVacancies(jobs.data.vacancies); setItems(applicants.data.applications) } }).catch(e => { if (active) setError(errorMessage(e)) }); return () => { active = false } }, [])
  async function save(event: FormEvent) {
    event.preventDefault(); if (busy) return; setBusy(true); setError(''); setNotice('')
    try { const body = { ...form, deadline: new Date(form.deadline).toISOString() }; const { data } = editing ? await api.put(`/recruitment/vacancies/${editing}`, body) : await api.post('/recruitment/vacancies', body); setVacancies(current => [data.vacancy, ...current.filter(v => v._id !== data.vacancy._id)]); setEditing(''); setForm({ ...blankVacancy, employer: user?.employerName || '' }); setNotice('Vacancy saved.') } catch (e) { setError(errorMessage(e)) } finally { setBusy(false) }
  }
  function edit(v: Vacancy) { const local = new Date(new Date(v.deadline).getTime() - new Date(v.deadline).getTimezoneOffset() * 60000).toISOString().slice(0, 16); setEditing(v._id); setForm({ title: v.title, employer: v.employer, location: v.location, description: v.description, requirements: v.requirements, employmentType: v.employmentType, deadline: local, status: v.status }) }
  async function view(id: string) { setBusy(true); setError(''); try { setSelected((await api.get(`/applications/${id}`)).data.application) } catch (e) { setError(errorMessage(e)) } finally { setBusy(false) } }
  async function updateStatus(item: Summary, status: string) {
    if (status === item.status) return; setBusy(true); setError('')
    try { const { data } = await api.patch(`/recruitment/applications/${item._id}/status`, { status }); setItems(current => current.map(v => v._id === item._id ? data.application : v)); if (selected?._id === item._id) setSelected((await api.get(`/applications/${item._id}`)).data.application); setNotice('Application status updated.') } catch (e) { setError(errorMessage(e)) } finally { setBusy(false) }
  }
  return <section className="applications-page"><span className="eyebrow">VERIFIED EMPLOYER WORKSPACE</span><h1 className="page-title">Manage vacancies & applications</h1><p>Manage {user?.role === 'admin' ? 'hosted' : 'your organization’s'} vacancies and review applicants. Applicant information is private; use it only for recruitment.</p>{error && <p className="error" role="alert">{error}</p>}<p role="status">{notice}</p>
    <form className="application-panel application-form" onSubmit={save}><h2>{editing ? 'Edit hosted vacancy' : 'Create hosted vacancy'}</h2>{(['title', 'employer', 'location'] as const).map(field => <label htmlFor={`vacancy-${field}`} key={field}>{field === 'title' ? 'Job title' : field === 'employer' ? 'Employer' : 'Location'}<input id={`vacancy-${field}`} required minLength={2} maxLength={field === 'location' ? 150 : 120} readOnly={field === 'employer' && user?.role === 'employer'} disabled={busy} value={form[field]} onChange={e => setForm({ ...form, [field]: e.target.value })}/></label>)}
      <label htmlFor="vacancy-description">Job description<textarea id="vacancy-description" required minLength={20} maxLength={12000} rows={5} disabled={busy} value={form.description} onChange={e => setForm({ ...form, description: e.target.value })}/></label><label htmlFor="vacancy-requirements">Requirements<textarea id="vacancy-requirements" required minLength={10} maxLength={6000} rows={4} disabled={busy} value={form.requirements} onChange={e => setForm({ ...form, requirements: e.target.value })}/></label><label htmlFor="vacancy-type">Employment type<select id="vacancy-type" disabled={busy} value={form.employmentType} onChange={e => setForm({ ...form, employmentType: e.target.value })}>{employmentTypes.map(type => <option key={type}>{type}</option>)}</select></label><label htmlFor="vacancy-deadline">Application deadline (your local time)<input id="vacancy-deadline" type="datetime-local" required disabled={busy} value={form.deadline} onChange={e => setForm({ ...form, deadline: e.target.value })}/></label><label htmlFor="vacancy-status">Vacancy status<select id="vacancy-status" disabled={busy} value={form.status} onChange={e => setForm({ ...form, status: e.target.value as 'active' | 'closed' })}><option value="active">Active</option><option value="closed">Closed</option></select></label><div className="application-actions"><button className="btn" disabled={busy}>Save vacancy</button>{editing && <button type="button" className="job-secondary" disabled={busy} onClick={() => { setEditing(''); setForm({ ...blankVacancy, employer: user?.employerName || '' }) }}>Cancel edit</button>}</div>
    </form><h2>Hosted vacancies</h2><div className="applications-grid">{vacancies.map(v => <article className="application-panel" key={v._id}><h3>{v.title}</h3><p>{v.employer} · {open(v) ? 'Active' : 'Closed'}</p><p>Deadline: {date(v.deadline)}</p><button className="job-secondary" disabled={busy} onClick={() => edit(v)}>Edit vacancy</button></article>)}</div><h2>Received applications</h2>{!items.length && <p>No applications received yet.</p>}{items.map(item => <article className="application-panel" key={item._id}><h3>{item.title}</h3><p>{item.reference} · {date(item.createdAt)}</p><label htmlFor={`status-${item._id}`}>Application status<select id={`status-${item._id}`} value={item.status} disabled={busy} onChange={e => void updateStatus(item, e.target.value)}>{statuses.map(status => <option key={status}>{status}</option>)}</select></label><button className="job-secondary" disabled={busy} onClick={() => void view(item._id)}>Review applicant</button></article>)}{selected && <ApplicationRecord application={selected}/>}<p className="application-muted">Showing the latest 100 records. Closing a vacancy preserves received applications.</p>
  </section>
}
