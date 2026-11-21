import { useEffect, useId, useRef, useState } from 'react'
import type { DragEvent } from 'react'
import { FileUp, LoaderCircle, ShieldCheck } from 'lucide-react'
import { api, errorMessage } from './auth'
import { cvFileError } from './cvUploadPolicy'
import type { ExtractedCv } from './cvUploadPolicy'
import './CvUpload.css'

export default function CvUpload({ disabled = false, onExtracted, onBusyChange, inputId }: { disabled?: boolean; onExtracted: (cv: ExtractedCv) => void; onBusyChange?: (busy: boolean) => void; inputId?: string }) {
  const id = useId(), input = useRef<HTMLInputElement>(null), request = useRef<AbortController | null>(null), mounted = useRef(true)
  const [busy, setBusy] = useState(false), [dragging, setDragging] = useState(false), [error, setError] = useState(''), [result, setResult] = useState<ExtractedCv | null>(null)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; request.current?.abort() } }, [])
  async function extract(files: File[]) {
    if (disabled || request.current) return
    setError(''); setResult(null)
    if (files.length !== 1) { setError('Upload one CV file at a time.'); return }
    const file = files[0], failure = cvFileError(file)
    if (failure) { setError(failure); return }
    const controller = new AbortController(); request.current = controller; setBusy(true); onBusyChange?.(true)
    try {
      const data = new FormData(); data.append('file', file)
      const response = await api.post('/cv-upload', data, { signal: controller.signal, timeout: 40000 })
      if (controller.signal.aborted || !mounted.current) return
      const extracted = response.data.extracted as ExtractedCv
      if (!extracted || typeof extracted.text !== 'string' || !Array.isArray(extracted.warnings)) throw new Error('Invalid extraction response')
      setResult(extracted); onExtracted(extracted)
    } catch (error) { if (!controller.signal.aborted && mounted.current) setError(errorMessage(error)) }
    finally { if (request.current === controller) { request.current = null; if (mounted.current) { setBusy(false); onBusyChange?.(false) } } }
  }
  function drop(event: DragEvent<HTMLDivElement>) { event.preventDefault(); setDragging(false); if (!disabled && !busy) void extract(Array.from(event.dataTransfer.files)) }
  return <section className="cv-upload" aria-label="Upload CV document" aria-busy={busy}>
    <div className={`cv-dropzone ${dragging ? 'is-dragging' : ''}`} onDragOver={event => { event.preventDefault(); if (!disabled && !busy) setDragging(true) }} onDragLeave={() => setDragging(false)} onDrop={drop}>
      <FileUp aria-hidden="true"/><h3>Upload your CV</h3><p>Drag and drop a PDF, DOCX or TXT file here</p><span>Maximum 5 MB · one file at a time</span>
      <input ref={input} id={inputId || id} type="file" accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain" hidden disabled={disabled || busy} onChange={event => { const files = Array.from(event.target.files || []); event.target.value = ''; if (files.length) void extract(files) }}/>
      <button type="button" className="btn" disabled={disabled || busy} onClick={() => input.current?.click()}>{busy ? <><LoaderCircle className="spin" size={17}/>Extracting text…</> : 'Browse Files'}</button>
      {busy && <button type="button" className="cv-upload-cancel" onClick={() => request.current?.abort()}>Cancel upload</button>}
    </div>
    <p className="cv-upload-privacy"><ShieldCheck aria-hidden="true"/>Files are processed privately on the backend. Only extracted text is shown below; no file is sent to OpenAI or saved automatically.</p>
    {error && <p className="error" role="alert">{error} Your current text has been kept. You can also paste your CV manually.</p>}
    {result && <div className="cv-upload-result" role="status"><strong>Text extracted from {result.filename}</strong><p>Review and edit the content below before analyzing or saving. Original layout and images are not preserved.</p>{result.warnings.length > 0 && <ul>{result.warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul>}</div>}
  </section>
}
