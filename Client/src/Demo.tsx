import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth, errorMessage } from './auth'

export function ExploreDemo() {
  const { startDemo } = useAuth()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function enter() {
    setBusy(true)
    try { await startDemo(); navigate('/dashboard') }
    catch (e) { setError(errorMessage(e)); setBusy(false) }
  }
  return <div><button type="button" className="btn" disabled={busy} onClick={enter}>{busy ? 'Preparing your workspace…' : 'Explore Demo'}</button>
    {error && <p role="alert" className="error">{error}</p>}</div>
}

export function DemoBanner() {
  const { user, startDemo, logout, refresh } = useAuth()
  const demo = user?.demo
  const navigate = useNavigate()
  const [time, setTime] = useState(Date.now)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [source, setSource] = useState('')
  useEffect(() => {
    const timer = window.setInterval(() => setTime(Date.now()), 1000)
    const response = (event: Event) => setSource((event as CustomEvent).detail)
    window.addEventListener('demo-response', response)
    return () => { window.clearInterval(timer); window.removeEventListener('demo-response', response) }
  }, [])
  const expiry = Date.parse(demo?.expiresAt || '')
  useEffect(() => {
    const timer = window.setTimeout(() => void refresh(), Math.max(0, expiry - Date.now()) + 500)
    return () => window.clearTimeout(timer)
  }, [expiry, refresh])
  if (!demo) return null
  const seconds = Math.max(0, Math.ceil((expiry - time) / 1000))
  async function change(reset: boolean) {
    setBusy(true); setError('')
    try {
      if (reset) await startDemo(true)
      else await logout()
      navigate(reset ? '/dashboard' : '/', { replace: true })
    } catch (e) { setError(errorMessage(e)) }
    finally { setBusy(false) }
  }
  return <aside className="demo-banner" aria-label="Portfolio demo">
    <div><strong>Demo · Naledi Mokoena</strong> · <span role="timer">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2,'0')} left</span>
      <p>Fictional data only. Changes expire. Please keep personal information out of this demo.</p>
      <p role="status">{demo.live ? `${demo.remaining} of 4 live requests left · ${source === 'sample' ? 'Live AI unavailable. Showing a pre-generated example.' : source === 'live' ? 'Live AI response' : 'Live AI enabled. Inputs go to OpenAI. Saved examples are pre-generated.'}` : 'Pre-generated AI examples · Responses do not assess your input.'}</p>
    </div>
    <button disabled={busy} onClick={() => change(true)}>Reset demo</button>
    <button disabled={busy} onClick={() => change(false)}>Exit demo</button>
    {error && <p role="alert">{error}</p>}
  </aside>
}
