import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { api, errorMessage, useAuth } from './auth'
import './Workspace.css'
import RoadmapDashboard from './RoadmapDashboard'
import type { RoadmapPlan } from './roadmapProgress'

type Profile = { education: string; interests: string; skills: string; experience: string; goals: string; constraints: string }
type Plan = RoadmapPlan
type Workspace = { profile?: Profile; roadmap?: Plan }
const empty: Profile = { education: '', interests: '', skills: '', experience: '', goals: '', constraints: '' }

export function ProfilePage() {
  const [profile, setProfile] = useState<Profile>(empty), [status, setStatus] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(true)
  useEffect(() => { let active = true; api.get('/workspace').then(({ data }) => { if (active) setProfile({ ...empty, ...data.workspace?.profile }) }).catch(e => { if (active) setError(errorMessage(e)) }).finally(() => { if (active) setBusy(false) }); return () => { active = false } }, [])
  async function save(event: FormEvent) { event.preventDefault(); setBusy(true); setError(''); setStatus(''); try { await api.put('/workspace/profile', profile); setStatus('Profile saved. You can return to it after signing in again.') } catch (e) { setError(errorMessage(e)) } finally { setBusy(false) } }
  return <div className="workspace-module"><h1 className="page-title">Your career profile</h1><p>Your saved education, interests and goals help you plan your next steps. Avoid sensitive personal information.</p><form className="workspace-panel" onSubmit={save}>{(Object.keys(empty) as (keyof Profile)[]).map(key => <label key={key} htmlFor={`profile-${key}`}>{key.charAt(0).toUpperCase() + key.slice(1)}{['education', 'goals'].includes(key) ? ' (required)' : ' (optional)'}<textarea id={`profile-${key}`} rows={3} maxLength={1000} minLength={['education', 'goals'].includes(key) ? 2 : 0} required={['education', 'goals'].includes(key)} value={profile[key]} disabled={busy} onChange={e => setProfile({ ...profile, [key]: e.target.value })}/></label>)}<button className="btn" disabled={busy}>{busy ? 'Please wait…' : 'Save profile'}</button></form>{error && <p className="error" role="alert">{error}</p>}<p role="status">{status}</p><Link to="/dashboard/learning-roadmap">Build your learning roadmap →</Link></div>
}

export function RoadmapPage() {
  const [workspace, setWorkspace] = useState<Workspace | null>(null), [target, setTarget] = useState(''), [skills, setSkills] = useState('')
  const [busy, setBusy] = useState(true), [error, setError] = useState(''), [status, setStatus] = useState('')
  useEffect(() => { let active = true; Promise.all([api.get('/workspace'), api.get('/workspace/results')]).then(([{ data }, saved]) => { if (!active) return; const w = data.workspace; const gaps = saved.data.results.find((item: Saved) => item.kind === 'cv')?.result?.skillGaps; setWorkspace(w); setTarget(w?.roadmap?.target || w?.profile?.goals?.slice(0, 120) || ''); setSkills(w?.roadmap?.skills?.join(', ') || (Array.isArray(gaps) ? gaps.slice(0, 5).map((gap: string) => gap.slice(0, 80)).join(', ') : '') || w?.profile?.skills?.slice(0, 80) || '') }).catch(e => { if (active) setError(errorMessage(e)) }).finally(() => { if (active) setBusy(false) }); return () => { active = false } }, [])
  async function generate(event: FormEvent) { event.preventDefault(); setBusy(true); setError(''); setStatus(''); try { const { data } = await api.post('/workspace/roadmap', { target, skills: skills.split(',').map(s => s.trim()).filter(Boolean) }); setWorkspace(data.workspace); setStatus('Roadmap saved.') } catch (e) { setError(errorMessage(e)) } finally { setBusy(false) } }
  async function toggle(index: number, completed: boolean) { setBusy(true); setError(''); try { const { data } = await api.patch(`/workspace/roadmap/steps/${index}`, { completed }); setWorkspace(data.workspace) } catch (e) { setError(errorMessage(e)) } finally { setBusy(false) } }
  const plan = workspace?.roadmap
  const editor = <form className="workspace-panel" onSubmit={generate}>
    <label htmlFor="roadmap-target">Target role<input id="roadmap-target" required minLength={2} maxLength={120} value={target} onChange={e => setTarget(e.target.value)} disabled={busy}/></label>
    <label htmlFor="roadmap-skills">Skills to build (1–5, separated by commas)<input id="roadmap-skills" required maxLength={408} value={skills} onChange={e => setSkills(e.target.value)} disabled={busy}/></label>
    <p>Skills are prefilled from your latest saved CV feedback when available. Review and edit them. Creating a new plan replaces the current plan and its completion marks.</p>
    <button className="btn" disabled={busy}>{busy ? 'Please wait…' : plan?.steps?.length ? 'Replace roadmap' : 'Create roadmap'}</button>
  </form>
  return <div className="workspace-module"><h1 className="page-title">Learning Roadmap</h1><p>Turn your career goal into a clear, achievable learning journey. Track each milestone as you build your skills at your own pace.</p>
    <Link to="/dashboard/profile">Update your career profile</Link>
    {error && <p className="error" role="alert">{error}</p>}<p role="status">{status}</p>
    {busy && !plan && <p role="status">Loading your learning plan…</p>}
    {plan?.steps?.length ? <><RoadmapDashboard key={`${plan.createdAt || ''}-${plan.target}`} plan={plan} busy={busy} onToggle={(index, completed) => void toggle(index, completed)}/><details className="roadmap-editor"><summary>Edit target or replace your roadmap</summary>{editor}</details></> : <>{!busy && <RoadmapDashboard plan={{ target: '', skills: [], steps: [] }}/>} {editor}</>}
    <p className="roadmap-muted">Your roadmap is a saved planning template. It makes no AI request and recommends no unverified courses.</p>
  </div>
}

type Analytics = { summary?: { jobs: number; applications: number }; saved: { career: number; cv: number; interview: number }; learning: { total: number; completed: number }; profileComplete: boolean }
export function AnalyticsPage() {
  const [data, setData] = useState<Analytics | null>(null), [plan, setPlan] = useState<Plan | null>(null), [error, setError] = useState('')
  useEffect(() => {
    let active = true
    Promise.all([api.get('/workspace/analytics'), api.get('/workspace')]).then(([activity, workspace]) => {
      if (active) { setData(activity.data); setPlan(workspace.data.workspace?.roadmap || null) }
    }).catch(e => { if (active) setError(errorMessage(e)) })
    return () => { active = false }
  }, [])
  const labels = { career: 'Career Coach', cv: 'CV Coach', interview: 'Interviews' }
  const totalSaved = data ? Object.values(data.saved).reduce((sum, count) => sum + count, 0) : 0
  const largest = data ? Math.max(1, ...Object.values(data.saved)) : 1
  return <div className="workspace-module"><h1 className="page-title">Career Analytics</h1><p>A clear view of your saved coaching activity and current learning journey. Your own actions shape these numbers.</p>
    {error && <p className="error" role="alert">{error}</p>}{!data && !error && <p role="status">Loading your progress…</p>}
    {data && <>
      <div className="workspace-metrics">{Object.entries(data.saved).map(([kind, count]) => <article className="workspace-panel" key={kind}><h2>{count}</h2><p>Saved {kind} feedback</p></article>)}</div>
      <section className="roadmap-card activity-chart" aria-label="Saved coaching activity"><span className="roadmap-eyebrow">YOUR SAVED ACTIVITY</span><h2>Coaching feedback by module</h2><p className="activity-total">{totalSaved} saved feedback {totalSaved === 1 ? 'result' : 'results'}</p>
        {Object.entries(data.saved).map(([kind, count]) => <div className="activity-row" key={kind}><span>{labels[kind as keyof typeof labels]}</span><span className="activity-track" role="img" aria-label={`${labels[kind as keyof typeof labels]}: ${count} saved results`}><span style={{ width: `${count / largest * 100}%` }}/></span><strong>{count}</strong></div>)}
        <p className="roadmap-muted">Counts of currently saved feedback, not all coaching sessions. Saving twice counts twice; deleting feedback reduces the count. These are not readiness or hiring scores.</p>
        {!totalSaved && <p>No saved feedback yet. Complete a coaching session and select Save feedback to start your history.</p>}
      </section>
      {data.summary && <section className="workspace-panel"><h2>Job search activity</h2>
        <p>{data.summary.jobs} saved vacancies · {data.summary.applications} direct applications</p>
        <p>These fictional applications show how to track progress from submission to interview.</p>
      </section>}
      <p className="roadmap-muted">Career profile: {data.profileComplete ? 'Education and goal saved' : 'Ready to complete'}</p>
      <RoadmapDashboard key={`${plan?.createdAt || ''}-${plan?.target || ''}`} plan={plan || { target: '', skills: [], steps: [] }}/>
      <Link to="/dashboard/learning-roadmap">Continue your roadmap →</Link>
    </>}
  </div>
}

type Saved = { _id: string; kind: string; createdAt: string; result: unknown }
function FeedbackValue({ value }: { value: unknown }) {
  if (typeof value === 'string' || typeof value === 'number') return <p style={{ whiteSpace: 'pre-wrap' }}>{String(value)}</p>
  if (Array.isArray(value)) return <ul>{value.map((v, i) => <li key={i}><FeedbackValue value={v}/></li>)}</ul>
  if (value && typeof value === 'object') return <div>{Object.entries(value).map(([key, v]) => <section key={key}><strong>{key.replace(/([A-Z])/g, ' $1')}</strong><FeedbackValue value={v}/></section>)}</div>
  return null
}
export function SavedFeedback({ kind, result }: { kind: 'career' | 'cv' | 'interview'; result?: unknown }) {
  const { user } = useAuth()
  const [items, setItems] = useState<Saved[]>([]), [error, setError] = useState(''), [busy, setBusy] = useState(false), [status, setStatus] = useState('')
  async function load() { const { data } = await api.get('/workspace/results'); setItems(data.results.filter((item: Saved) => item.kind === kind)) }
  useEffect(() => { let active = true; api.get('/workspace/results').then(({ data }) => { if (active) setItems(data.results.filter((item: Saved) => item.kind === kind)) }).catch(e => { if (active) setError(errorMessage(e)) }); return () => { active = false } }, [kind])
  async function save() { if (busy) return; setBusy(true); setError(''); setStatus(''); try { await api.post('/workspace/results', { kind, result }); await load(); setStatus('Feedback saved to your account.') } catch (e) { setError(errorMessage(e)) } finally { setBusy(false) } }
  async function remove(id: string) { setBusy(true); setError(''); try { await api.delete(`/workspace/results/${id}`); setItems(items.filter(item => item._id !== id)) } catch (e) { setError(errorMessage(e)) } finally { setBusy(false) } }
  return <section className="workspace-panel" aria-label="Saved feedback"><h2>Saved feedback</h2><p>{user?.demo ? "Examples and saved feedback are temporary. Reset or exit to end access." : <>Save feedback to keep it after refresh or logout. This stores the displayed feedback in your account, including any personal details it contains. Raw CVs and interview answers are not saved. Review suggestions for accuracy.</>}</p>{Boolean(result) && <button className="btn" disabled={busy} onClick={() => void save()}>Save feedback</button>}{error && <p className="error" role="alert">{error}</p>}<p role="status">{status}</p>{items.length ? items.map(item => <details key={item._id}><summary>{kind} feedback · {new Date(item.createdAt).toLocaleString()}</summary><FeedbackValue value={item.result}/><button type="button" disabled={busy} onClick={() => void remove(item._id)}>Delete saved feedback</button></details>) : <p>No saved feedback in your latest 30 results.</p>}</section>
}
