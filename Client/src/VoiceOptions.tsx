import { useEffect, useState } from 'react'
import { api, errorMessage } from './auth'
type Readiness = { configurationReady: boolean; allowedDurations: number[]; blockers: { code: string; message: string }[]; verification: string }
export default function VoiceOptions({ seconds, onDuration, onReady }: { seconds: number; onDuration: (value: number) => void; onReady: (value: boolean) => void }) {
  const [configuration, setConfiguration] = useState<Readiness | null>(null), [error, setError] = useState(''), [revision, setRevision] = useState(0)
  useEffect(() => {
    let active = true
    api.get('/ai/interview-coach/realtime/configuration').then(({ data }) => { if (active) { setConfiguration(data); if (!data.allowedDurations.includes(seconds)) onDuration(data.allowedDurations[0] || 300); onReady(data.configurationReady && data.allowedDurations.length > 0) } }).catch(e => { if (active) { setError(errorMessage(e)); onReady(false) } })
    return () => { active = false }
  }, [revision, onReady, onDuration, seconds])
  return <div className="voice-readiness">
    <label htmlFor="interview-duration">Interview duration</label><select id="interview-duration" value={seconds} onChange={e => onDuration(Number(e.target.value))}><option value={300}>5 minutes</option><option value={600} disabled={Boolean(configuration && !configuration.allowedDurations.includes(600))}>10 minutes</option></select>
    <p className="interview-note">The server must approve the selected duration. Both durations reserve the full reviewed voice allowance plus feedback. Usage safeguards may end an interview earlier.</p>
    {!configuration && !error && <p role="status">Checking voice configuration and shared application budget…</p>}
    {error && <p className="error" role="alert">{error}</p>}
    {configuration && <><p role="status"><strong>{configuration.configurationReady ? 'Configuration ready — live voice not yet verified' : 'Live voice unavailable — Text Mode is available'}</strong></p>{configuration.blockers.length > 0 && <ul>{configuration.blockers.map(item => <li key={item.code}>{item.message}</li>)}</ul>}<p className="interview-note">{configuration.verification}</p></>}
    <button type="button" className="voice-control" onClick={() => { setConfiguration(null); setError(''); onReady(false); setRevision(value => value + 1) }}>Recheck voice availability</button>
  </div>
}
