// Full platform browser test with real Express routes, in-memory database adapters and mocked AI.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { resolve as resolvePath } from 'node:path'
import assert from 'node:assert/strict'
const productionProxy = process.argv.includes('--production-proxy')
if (productionProxy) {
  process.env.NODE_ENV = 'production'
  process.env.CLIENT_ORIGIN = 'https://127.0.0.1:5183'
  process.env.TRUST_PROXY_HOPS = '1'
}

const candidates = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe']
const executable = candidates.find(path => path && existsSync(path))
if (!executable) throw new Error('Set CHROME_PATH to an installed Chrome/Chromium browser.')
const artifacts = resolvePath('node_modules/.tmp/platform-ui')
mkdirSync(artifacts, { recursive: true })
const browser = spawn(executable, ['--headless=new', ...(productionProxy ? ['--ignore-certificate-errors'] : []), '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--disable-sync', '--disable-extensions', '--remote-debugging-port=0', `--user-data-dir=${resolvePath(`node_modules/.tmp/platform-browser-${process.pid}`)}`, 'about:blank'], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] })
let socket
const pending = new Map(), handlers = new Set()
let nextId = 0, sessionId
function command(method, params = {}, target = sessionId) {
  const id = ++nextId
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout: ${method}`)) }, 10000)
    pending.set(id, { resolve: value => { clearTimeout(timer); resolve(value) }, reject: error => { clearTimeout(timer); reject(error) } })
    socket.send(JSON.stringify({ id, method, params, ...(target ? { sessionId: target } : {}) }))
  })
}
async function evaluate(expression) {
  const result = await command('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text + ': ' + result.exceptionDetails.exception?.description)
  return result.result.value
}
async function until(expression) {
  for (let i = 0; i < 100; i++) { if (await evaluate(expression)) return; await new Promise(resolve => setTimeout(resolve, 70)) }
  throw new Error(`UI condition timed out: ${expression}\n${await evaluate('document.body.innerText')}`)
}
async function load(method, params = {}) {
  const loaded = new Promise((resolve, reject) => {
    const timer = setTimeout(() => { handlers.delete(handler); reject(new Error('Page load timed out')) }, 30000)
    const handler = message => { if (message.method === 'Page.loadEventFired' && message.sessionId === sessionId) { clearTimeout(timer); handlers.delete(handler); resolve() } }
    handlers.add(handler)
  })
  await command(method, params)
  await loaded
}
const click = label => evaluate(`(() => { const button = [...document.querySelectorAll('button')].find(node => node.textContent.trim() === ${JSON.stringify(label)}); if (!button || button.disabled) throw new Error('Button unavailable: ' + ${JSON.stringify(label)}); button.click(); })()`)
const fill = (id, value) => evaluate(`(() => { const input = document.getElementById(${JSON.stringify(id)}); const setter = Object.getOwnPropertyDescriptor(input.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, 'value').set; setter.call(input, ${JSON.stringify(value)}); input.dispatchEvent(new Event('input', { bubbles: true })); })()`)


import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const portfolio = process.argv.includes('--demo')
const { start } = require(portfolio ? '../../Server/testSupport/demoFixture.cjs' : '../../Server/testSupport/platformFixture.cjs')
const cvFiles = require('../../Server/testSupport/cvFiles.cjs')
process.env.JOBS_PROVIDER = 'demo'
let fixture
const vite = productionProxy ? null : spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5182', '--strictPort'], { windowsHide: true, stdio: 'pipe' })
let viteOutput = ''
vite?.stdout.on('data', d => { viteOutput += d })
vite?.stderr.on('data', d => { viteOutput += d })
let cookie = '', apiFailure = false, jobFailure = false
let activeUpload
const failures = [], requests = []
let proxy
try {
  if (!portfolio) fixture = await start()
  if (!portfolio && productionProxy) proxy = await (await import('./productionProxy.mjs')).startProductionProxy(fixture.base, url => { const path = url.split('?')[0]; return (apiFailure && path === '/api/workspace/analytics') || (jobFailure && path === '/api/jobs') })
  for (let i = 0; !productionProxy && i < 100; i++) {
    try { if ((await fetch('http://127.0.0.1:5182')).ok) break } catch {}
    if (i === 99) throw new Error('Vite failed to start: ' + viteOutput)
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  const endpoint = await new Promise((resolve, reject) => {
    let output = ''
    const timer = setTimeout(() => reject(new Error('Headless browser did not start.')), 10000)
    browser.on('error', error => { clearTimeout(timer); reject(error) })
    browser.stderr.on('data', data => { output += String(data); writeFileSync(resolvePath(artifacts, 'browser-stderr.log'), output); const match = output.match(/DevTools listening on (ws:\/\/[^\s]+)/); if (match) { clearTimeout(timer); resolve(match[1]) } })
  })
  socket = new WebSocket(endpoint)
  await new Promise((resolve, reject) => { socket.addEventListener('open', resolve, { once: true }); socket.addEventListener('error', reject, { once: true }) })
  socket.addEventListener('message', event => {
    const message = JSON.parse(String(event.data))
    if (message.id && pending.has(message.id)) { const entry = pending.get(message.id); pending.delete(message.id); if (message.error) entry.reject(new Error(JSON.stringify(message.error))); else entry.resolve(message.result); return }
    for (const handler of handlers) handler(message)
  })
  const target = await command('Target.createTarget', { url: 'about:blank' }, null)
  sessionId = (await command('Target.attachToTarget', { targetId: target.targetId, flatten: true }, null)).sessionId
  await command('Page.enable'); await command('Runtime.enable')

  handlers.add(message => {
    if (message.method === 'Runtime.exceptionThrown') failures.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text)
    if (productionProxy && message.method === 'Network.requestWillBeSent') requests.push(message.params.request.method + ' ' + new URL(message.params.request.url).pathname)
    if (message.method !== 'Fetch.requestPaused') return
    void (async () => {
      const paused = message.params, req = paused.request
      const path = new URL(req.url).pathname
      requests.push(req.method + ' ' + path)
      let response
      if ((apiFailure && path === '/api/workspace/analytics') || (jobFailure && path === '/api/jobs')) response = new Response(JSON.stringify({ message: 'The service is temporarily unavailable. Please try again.' }), { status: 503 })
      else {
        if (path === '/api/cv-upload') {
          // CDP omits binary file bodies. Reconstruct only the selected synthetic fixture here;
          // the production-proxy run sends actual browser multipart bytes without interception.
          assert.ok(activeUpload)
          const form = new FormData(); form.append('file', new Blob([activeUpload.bytes], { type: activeUpload.mime }), activeUpload.name)
          response = await fetch(fixture.base + path, { method: 'POST', headers: cookie ? { Cookie: cookie } : {}, body: form })
        } else response = await fetch(fixture.base + path + new URL(req.url).search, { method: req.method, headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, ...(req.postData ? { body: req.postData } : {}) })
        const setCookie = response.headers.get('set-cookie')
        if (setCookie) cookie = path.endsWith('/logout') ? '' : setCookie.split(';')[0]
      }
      await command('Fetch.fulfillRequest', { requestId: paused.requestId, responseCode: response.status, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], body: Buffer.from(await response.text()).toString('base64') })
    })().catch(error => failures.push(String(error)))
  })
  if (productionProxy) await command('Network.enable')
  else await command('Fetch.enable', { patterns: [{ urlPattern: '*/api/*', requestStage: 'Request' }] })
  async function go(path) { await load('Page.navigate', { url: (proxy?.origin || 'http://127.0.0.1:5182') + path }) }
  async function named(name, value) {
    await evaluate(`(() => { const input = document.querySelector('[name="${name}"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(value)}); input.dispatchEvent(new Event('input', { bubbles: true })); })()`)
  }
  async function chooseCv(bytes, name, mime, selector = '.cv-upload input[type=file]') {
    activeUpload = { bytes, name, mime }
    const filePath = resolvePath(artifacts, name); writeFileSync(filePath, bytes)
    const doc = await command('DOM.getDocument'), input = await command('DOM.querySelector', { nodeId: doc.root.nodeId, selector })
    await command('DOM.setFileInputFiles', { nodeId: input.nodeId, files: [filePath] })
  }
  if (portfolio) {
    fixture = await start()
    proxy = await (await import('./productionProxy.mjs')).startProductionProxy(fixture.base, () => false)
    await go('/')
    await until("document.body.innerText.includes('Explore Demo')")
    await go('/login')
    await until("document.body.innerText.includes('Explore Demo')")
    await click('Explore Demo')
    await until("document.body.innerText.includes('Welcome, Naledi')")
    for (const width of [390, 768, 1440]) {
      await command('Emulation.setDeviceMetricsOverride', { width, height: 920, deviceScaleFactor: 1, mobile: width < 768 })
      for (const [path, text] of [['', '6 saved vacancies'], ['/career-coach', 'keyboard navigation'], ['/cv-coach', 'Fictional sample CV'], ['/interview-coach', 'Live voice is disabled'], ['/learning-roadmap', 'MongoDB'], ['/career-analytics', '3 direct applications'], ['/job-search', 'Example Baobab'], ['/my-applications', 'Interview invited']]) {
        await go('/dashboard' + path)
        await until('document.body.innerText.includes(' + JSON.stringify(text) + ')')
        if (path === '/cv-coach') {
          await evaluate("document.querySelector('.cv-submit').click()")
          await until("document.body.innerText.includes('Graduate developer with practical React')")
        }
        if (path === '/interview-coach') {
          await click('Start interview')
          await until("document.body.innerText.includes('How did you design your React task board?')")
        }
        assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), true, path + ' overflow at ' + width)
      }
      console.log('PASS demo routes, cookie persistence and layout at ' + width)
    }
    await click('Reset demo')
    await until("document.body.innerText.includes('Welcome, Naledi')")
    await click('Exit demo')
    await until("location.pathname === '/' && document.body.innerText.includes('Explore Demo')")
    assert.deepEqual(failures, [])
    assert.ok(!requests.some(r => r.includes('/realtime/sessions')))
    console.log('PASS reset, exit and fictional demo over HTTPS')
  } else {
  await go('/dashboard')
  await until("location.pathname === '/login'")
  console.log('PASS protected route redirects to login')
  await go('/register')
  await until("Boolean(document.querySelector('[name=name]'))")
  await named('name', 'University Student'); await named('email', 'lecturer-demo@example.com'); await named('password', 'University123!')
  await click('Create account')
  await until("location.pathname === '/dashboard'")
  if (productionProxy) {
    const cookies = (await command('Network.getCookies', { urls: [proxy.origin] })).cookies
    const session = cookies.find(item => item.name === 'rt_session')
    assert.ok(session?.secure && session.httpOnly && session.sameSite === 'Lax')
    assert.equal(session.path, '/')
    assert.equal(session.domain, '127.0.0.1')
    assert.equal(await evaluate("document.cookie.includes('rt_session')"), false)
    assert.equal(await evaluate("fetch('/api/auth/me').then(r=>r.status)"), 200)
    assert.equal(await evaluate("fetch('/api/no-such-endpoint').then(async r=>r.status===404 && r.headers.get('content-type').includes('application/json'))"), true)
    const { request: tlsRequest } = await import('node:https')
    async function hostile(headers) {
      return new Promise((resolve, reject) => {
        const req = tlsRequest(proxy.origin + '/api/auth/logout', { method: 'POST', rejectUnauthorized: false, headers: { Cookie: `rt_session=${session.value}`, 'Content-Type': 'application/json', ...headers } }, res => { res.resume(); resolve(res.statusCode) })
        req.on('error', reject); req.end('{}')
      })
    }
    assert.equal(await hostile({ Origin: 'https://untrusted.example', 'Sec-Fetch-Site': 'same-origin' }), 403)
    assert.equal(await hostile({ Origin: proxy.origin, 'Sec-Fetch-Site': 'cross-site' }), 403)
    assert.equal(await evaluate("fetch('/api/auth/me').then(r=>r.status)"), 200)
    console.log('PASS HTTPS production proxy: real Secure/HttpOnly/Lax host cookie, API routing and CSRF rejection')
  }
  await go('/dashboard/career-analytics')
  await until("document.body.innerText.includes('No saved feedback yet')")
  console.log('PASS registration and empty analytics component')
  await go('/dashboard/profile'); await until("Boolean(document.getElementById('profile-goals')) && !document.getElementById('profile-goals').disabled")
  await fill('profile-education', 'Diploma in Information Technology'); await fill('profile-goals', 'Junior developer'); await fill('profile-skills', 'JavaScript')
  await click('Save profile'); await until("document.body.innerText.includes('Profile saved.')")
  await load('Page.reload'); await until("document.getElementById('profile-goals')?.value === 'Junior developer'")
  console.log('PASS profile component saves and persists on refresh')
  await go('/dashboard/career-coach'); await until("Boolean(document.getElementById('career-message'))")
  await click('Use saved profile'); await until("document.getElementById('career-message').value.includes('Diploma in Information Technology')")
  await fill('career-message', 'How can I become a junior developer?'); await click('Send')
  await until("document.body.innerText.includes('Explore junior developer roles.')")
  await click('Save feedback'); await until("document.body.innerText.includes('Feedback saved to your account.')")
  console.log('PASS career chat and saved feedback')
  await go('/dashboard/cv-coach'); await until("Boolean(document.getElementById('cv-text'))")
  await chooseCv(cvFiles.pdf(), 'Uploaded graduate CV.pdf', 'application/pdf')
  await until("document.querySelector('.cv-upload-result') && !document.getElementById('cv-text').disabled")
  assert.ok((await evaluate("document.getElementById('cv-text').value")).includes('Information Technology'))
  assert.equal(fixture.applicationCollections.ApplicantCv.size, 0, 'upload previews do not save')
  assert.ok(!requests.some(request => request === 'POST /api/ai/cv-coach'), 'upload never analyzes automatically')
  const priorText = await evaluate("document.getElementById('cv-text').value")
  await chooseCv(cvFiles.pdf(''), 'Scanned CV.pdf', 'application/pdf')
  await until("document.body.innerText.includes('OCR is not available')")
  assert.equal(await evaluate("document.getElementById('cv-text').value"), priorText)
  const cvCoachService = require('../../Server/services/cvCoach')
  const mockCvAnalysis = cvCoachService.analyze
  try {
    cvCoachService.analyze = async () => { throw new Error('Mock provider outage') }
    await click('Analyze CV')
    await until("[...document.querySelectorAll('[role=alert]')].some(alert=>alert.textContent.includes('No automatic retry was made'))")
    assert.equal(await evaluate("document.getElementById('cv-text').value"), priorText)
  } finally {
    cvCoachService.analyze = mockCvAnalysis
  }
  await click('Analyze CV'); await until("document.body.innerText.includes('Your CV feedback')")
  await chooseCv(cvFiles.docx(), 'Uploaded graduate CV.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
  await until("document.querySelector('.cv-upload-result')?.textContent.includes('Uploaded graduate CV.docx') && !document.getElementById('cv-text').disabled")
  assert.equal(await evaluate("document.getElementById('cv-text').value"), cvFiles.sample)
  await click('Analyze CV'); await until("document.body.innerText.includes('Your CV feedback')")
  activeUpload = { bytes: Buffer.from(cvFiles.sample), name: 'Dropped CV.txt', mime: 'text/plain' }
  await evaluate(`(() => { const bytes=Uint8Array.from(atob(${JSON.stringify(activeUpload.bytes.toString('base64'))}),c=>c.charCodeAt(0)); const transfer=new DataTransfer(); transfer.items.add(new File([bytes],'Dropped CV.txt',{type:'text/plain'})); document.querySelector('.cv-dropzone').dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:transfer})); })()`)
  await until("document.querySelector('.cv-upload-result')?.textContent.includes('Dropped CV.txt')")
  await fill('cv-text', cvFiles.sample + ' Edited after upload: verified project evidence.')
  await click('Save CV privately'); await until("document.body.innerText.includes('CV saved privately.')")
  const reusableCvId = [...fixture.applicationCollections.ApplicantCv.keys()][0]
  assert.ok(reusableCvId)
  await command('Emulation.setDeviceMetricsOverride', { width: 390, height: 950, deviceScaleFactor: 1, mobile: true })
  await until("document.querySelector('.sidebar').getBoundingClientRect().right <= 1")
  assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true)
  const cvShot = await command('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true }); writeFileSync(resolvePath(artifacts, 'cv-upload-mobile.png'), Buffer.from(cvShot.data, 'base64'))
  await command('Emulation.clearDeviceMetricsOverride')
  await fill('cv-text', 'Education: Diploma in IT. Skills: JavaScript and teamwork. Experience: Built a website for a college project.')
  await click('Analyze CV'); await until("document.body.innerText.includes('Your CV feedback')")
  await click('Save feedback'); await until("document.body.innerText.includes('Feedback saved to your account.')")
  await load('Page.reload'); await until("document.querySelectorAll('details').length === 1")
  await evaluate('document.querySelector("details").open = true')
  assert.ok((await evaluate('document.body.innerText')).includes('Describe your project contribution.'))
  console.log('PASS pasted, PDF and DOCX CV analysis, upload error retaining text, and saved feedback after refresh')
  await go('/dashboard/interview-coach'); await until("Boolean(document.getElementById('interview-job'))")
  await evaluate("document.querySelectorAll('input[name=interview-mode]')[1].click()")
  await until("document.body.innerText.includes('Live voice unavailable')")
  assert.equal(await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Start interview')).disabled"), true)
  assert.ok(!requests.some(r => /\/realtime\/sessions/.test(r)))
  await evaluate("document.querySelectorAll('input[name=interview-mode]')[0].click()")
  await fill('interview-job', 'Junior developer'); await click('Start interview')
  for (let i = 0; i < 5; i++) {
    await until(`document.body.innerText.includes('Question ${i + 1} of 5')`)
    await fill('interview-answer', `Example ${i + 1}: I built and tested a college project with my team.`)
    await click(i === 4 ? 'Submit & get feedback' : 'Submit answer')
  }
  await until("document.body.innerText.includes('Your interview feedback')")
  assert.equal(await evaluate("document.querySelectorAll('.interview-answer-review article').length"), 5)
  await click('Save feedback'); await until("document.body.innerText.includes('Feedback saved to your account.')")
  console.log('PASS complete text interview, evaluation and saved feedback')
  await go('/dashboard/learning-roadmap'); await until("Boolean(document.getElementById('roadmap-target')) && !document.getElementById('roadmap-target').disabled")
  assert.ok((await evaluate('document.body.innerText')).includes('Your next chapter starts here'))
  assert.equal(await evaluate("document.getElementById('roadmap-target').value"), 'Junior developer')
  assert.equal(await evaluate("document.getElementById('roadmap-skills').value"), 'Testing')
  await fill('roadmap-target', 'Junior developer'); await fill('roadmap-skills', 'Testing, JavaScript')
  await click('Create roadmap'); await until("document.body.innerText.includes('Roadmap saved.')")
  await until("document.querySelector('[data-roadmap-percentage]')?.textContent === '0%'")
  await evaluate('document.querySelector(".step-check input").click()')
  await until("document.body.innerText.includes('1 of 5 steps completed')")
  await load('Page.reload'); await until("document.querySelector('.step-check input')?.checked")
  assert.equal(await evaluate("document.querySelector('[data-roadmap-percentage]').textContent"), '20%')
  assert.equal(await evaluate("document.querySelectorAll('.roadmap-week').length"), 5)
  await evaluate("document.querySelectorAll('.roadmap-week')[1].focus()")
  assert.equal(await evaluate("document.activeElement === document.querySelectorAll('.roadmap-week')[1]"), true)
  await command('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r', windowsVirtualKeyCode: 13 })
  await command('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
  await until("document.querySelector('.roadmap-week-detail strong')?.textContent.includes('Testing')")
  await evaluate("document.querySelectorAll('.step-check input')[1].click()")
  await until("document.querySelector('[data-roadmap-percentage]')?.textContent === '40%'")
  assert.equal(await evaluate("document.querySelector('progress[aria-label=\"Testing practice milestone completion\"]').value"), 1)
  await load('Page.reload'); await until("document.querySelector('[data-roadmap-percentage]')?.textContent === '40%'")
  await evaluate("[...document.querySelectorAll('.roadmap-filters button')].find(b=>b.textContent==='Completed').click()")
  assert.equal(await evaluate("document.querySelectorAll('.roadmap-milestones>li').length"), 2)
  await evaluate("[...document.querySelectorAll('.roadmap-filters button')].find(b=>b.textContent==='Remaining').click()")
  assert.equal(await evaluate("document.querySelectorAll('.roadmap-milestones>li').length"), 3)
  await evaluate("[...document.querySelectorAll('.roadmap-filters button')].find(b=>b.textContent==='All').click()")
  async function roadmapScreenshot(name) {
    const shot = await command('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true })
    writeFileSync(resolvePath(artifacts, name), Buffer.from(shot.data, 'base64'))
  }
  await command('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false })
  await evaluate("document.documentElement.dataset.theme='light'; window.scrollTo(0,0)")
  await roadmapScreenshot('roadmap-desktop.png')
  await command('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
  await until("document.querySelector('.sidebar').getBoundingClientRect().right <= 1")
  assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true)
  await roadmapScreenshot('roadmap-mobile.png')
  await evaluate("document.documentElement.dataset.theme='dark'")
  await roadmapScreenshot('roadmap-mobile-dark.png')
  await evaluate("document.documentElement.dataset.theme='light'")
  await command('Emulation.clearDeviceMetricsOverride')
  // Restore the original single completion for the rest of the platform regression flow.
  await evaluate("document.querySelectorAll('.step-check input')[1].click()")
  await until("document.querySelector('[data-roadmap-percentage]')?.textContent === '20%'")
  console.log('PASS roadmap current-state charts, skill linking, keyboard week selection, filters and light/dark mobile layout')
  console.log('PASS roadmap generation, completion and refresh persistence')
  await go('/dashboard/career-analytics'); await until("document.body.innerText.includes('1 of 5 steps completed')")
  assert.equal(await evaluate("[...document.querySelectorAll('.workspace-metrics h2')].map(n => n.textContent).join(',')"), '1,1,1')
  await command('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
  assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true)
  await command('Emulation.clearDeviceMetricsOverride')
  const screenshot = await command('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
  writeFileSync(resolvePath(artifacts, 'analytics.png'), Buffer.from(screenshot.data, 'base64'))
  await click('Sign out'); await until("location.pathname === '/login'")
  if (productionProxy) {
    assert.equal((await command('Network.getCookies', { urls: [proxy.origin] })).cookies.some(item => item.name === 'rt_session'), false)
    assert.equal(await evaluate("fetch('/api/auth/me').then(r=>r.status)"), 401)
    await go('/dashboard/profile'); await until("location.pathname === '/login'")
    console.log('PASS production logout clears the browser cookie and protected deep links redirect')
  }
  await named('email', 'lecturer-demo@example.com'); await named('password', 'University123!'); await click('Sign in')
  await until(productionProxy ? "location.pathname === '/dashboard/profile'" : "location.pathname.startsWith('/dashboard')")
  await go('/dashboard/career-analytics'); await until("document.body.innerText.includes('1 of 5 steps completed')")
  console.log('PASS analytics, mobile layout, logout/login persistence')
  await evaluate(`document.querySelector('a[href="/dashboard/job-search"]').click()`)
  await until("document.querySelectorAll('.job-card').length === 18")
  assert.ok((await evaluate('document.body.innerText')).includes('fictional'))
  async function searchJobs(value) {
    await evaluate("document.getElementById('jobs-keyword').focus(); document.getElementById('jobs-keyword').select()")
    await command('Input.insertText', { text: value })
  }
  await searchJobs('python')
  await until("document.querySelectorAll('.job-card').length === 2")
  await searchJobs('Example Lowveld')
  await until("document.querySelectorAll('.job-card').length === 1")
  await click('View details')
  await until("document.querySelector('dialog').open")
  assert.ok((await evaluate("document.querySelector('dialog').innerText")).includes('Qualifications'))
  assert.equal(await evaluate("document.querySelectorAll('a[target=_blank]').length"), 0)
  await evaluate("[...document.querySelector('dialog').querySelectorAll('button')].find(b=>b.textContent==='Save job').click()")
  await until("document.querySelector('dialog').innerText.includes('Job saved to your account.')")
  await click('Close details')
  await load('Page.reload')
  await until("document.body.innerText.includes('Saved jobs (1)')")
  await evaluate("document.querySelector('.jobs-toolbar input').click()")
  await until("document.querySelectorAll('.job-card').length === 1")
  await click('Remove saved job')
  await until("document.body.innerText.includes('No saved jobs match these filters')")
  await click('Clear filters')
  await until("document.querySelectorAll('.job-card').length === 18")
  async function selectJobFilter(id, value) {
    await evaluate(`(() => { const s=document.getElementById(${JSON.stringify(id)}); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(s,${JSON.stringify(value)}); s.dispatchEvent(new Event('change',{bubbles:true})); })()`)
  }
  await selectJobFilter('jobs-location', 'Durban')
  await until("document.querySelectorAll('.job-card').length === 2")
  assert.ok((await evaluate("[...document.querySelectorAll('.job-meta')].every(n=>n.textContent.includes('Durban'))")))
  await click('Clear filters')
  await selectJobFilter('jobs-employmentType', 'Part-time')
  await until("document.querySelectorAll('.job-card').length === 2")
  assert.ok((await evaluate("[...document.querySelectorAll('.job-meta')].every(n=>n.textContent.includes('Part-time'))")))
  await click('Clear filters')
  await selectJobFilter('jobs-experienceLevel', 'Graduate')
  await until("document.querySelectorAll('.job-card').length === 4")
  await command('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
  assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true)
  await evaluate("document.querySelector('.job-card h2 button').click()")
  await until("document.querySelector('dialog').open")
  assert.equal(await evaluate("document.querySelector('dialog').scrollWidth <= document.querySelector('dialog').clientWidth"), true)
  const jobsScreenshot = await command('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
  writeFileSync(resolvePath(artifacts, 'job-details-mobile.png'), Buffer.from(jobsScreenshot.data, 'base64'))
  await command('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await command('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await until("!document.querySelector('dialog').open")
  await command('Emulation.clearDeviceMetricsOverride')
  await searchJobs('no-such-job-zzzz')
  await until("document.body.innerText.includes('No jobs match your search')")
  await click('Clear filters')
  await until("document.querySelectorAll('.job-card').length === 18")
  jobFailure = true
  await load('Page.reload')
  await until("document.body.innerText.includes('The service is temporarily unavailable.')")
  jobFailure = false
  await click('Try again')
  await until("document.querySelectorAll('.job-card').length === 18")
  console.log('PASS jobs navigation, keyword/company/location/type/experience filters, details, demo labels, save/remove/refresh, mobile, empty and error/retry states')
  process.env.JOBS_PROVIDER = 'adzuna'
  process.env.ADZUNA_APP_ID = 'browser-test-id'
  process.env.ADZUNA_APP_KEY = 'browser-test-key'
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (url, config) => {
    if (!String(url).startsWith('https://api.adzuna.com/')) return originalFetch(url, config)
    const page = new URL(url).pathname.endsWith('/2') ? 2 : 1
    return new Response(JSON.stringify({ count: 13, results: [{ id: `browser-${page}`, title: page === 1 ? 'Software Developer' : 'Data Analyst', description: 'Graduate vacancy description from mocked Adzuna', company: { display_name: 'API Employer' }, location: { display_name: 'Johannesburg' }, redirect_url: `https://www.adzuna.co.za/jobs/land/ad/browser-${page}`, created: '2026-11-01T12:00:00Z', contract_time: 'full_time', salary_min: 250000 }] }), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }
  try {
    await load('Page.reload')
    await until("document.body.innerText.includes('Adzuna vacancy') && document.querySelectorAll('.job-card').length === 1")
    assert.equal(await evaluate("document.querySelector('.job-card').textContent.includes('Demo listing')"), false)
    assert.ok((await evaluate('document.body.innerText')).includes('250'))
    await click('View details'); await until("document.querySelector('dialog').open")
    assert.equal(await evaluate("document.querySelector('dialog a').href"), 'https://www.adzuna.co.za/jobs/land/ad/browser-1')
    assert.equal(await evaluate("document.querySelector('dialog a').textContent"), 'Apply on Employer Website')
    await click('Track opportunity')
    await until("document.querySelector('dialog').textContent.includes('Opportunity tracked. No external application has been submitted')")
    await evaluate("[...document.querySelector('dialog').querySelectorAll('button')].find(b=>b.textContent==='Save job').click()")
    await until("document.querySelector('dialog').textContent.includes('Remove saved job')")
    await click('Close details'); await click('Next page')
    await until("document.querySelector('.job-card')?.textContent.includes('Data Analyst')")
    await click('Previous page'); await until("document.querySelector('.job-card')?.textContent.includes('Software Developer')")
    await evaluate("document.querySelector('.jobs-toolbar input').click()")
    await until("document.body.innerText.includes('in your saved list') && document.querySelectorAll('.job-card').length === 1")
    await load('Page.reload'); await until("document.querySelectorAll('.job-card').length === 1")
    await evaluate("document.querySelector('.jobs-toolbar input').click()")
    await until("document.body.innerText.includes('in your saved list')")
    await click('Remove saved job'); await until("document.body.innerText.includes('No saved jobs match these filters')")
    console.log('PASS mocked live jobs: attribution, optional fields, application URL, pagination, saved snapshots across refresh and removal')
  } finally { globalThis.fetch = originalFetch; process.env.JOBS_PROVIDER = 'demo' }

  await go('/dashboard/career-analytics')
  await until("document.body.innerText.includes('1 of 5 steps completed')")
  apiFailure = true
  await load('Page.reload'); await until("document.body.innerText.includes('The service is temporarily unavailable.')")
  apiFailure = false
  await go('/dashboard/cv-coach'); await until("document.querySelectorAll('details').length === 1")
  await evaluate('document.querySelector("details").open = true'); await click('Delete saved feedback')
  await until("document.body.innerText.includes('No saved feedback in your latest 30 results.')")
  await evaluate(`fetch('/api/workspace/results', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'career', result: { reply: '<img src=x onerror="window.__unsafe=true">' } }) })`)
  await go('/dashboard/career-coach'); await until("document.querySelectorAll('details').length === 2")
  await evaluate('document.querySelector("details").open = true')
  assert.ok((await evaluate('document.body.innerText')).includes('<img src=x onerror='))
  assert.equal(await evaluate('Boolean(window.__unsafe)'), false)
  // Verify a finished plan and a replacement in the actual UI after other regression assertions.
  await go('/dashboard/learning-roadmap')
  await until("document.querySelectorAll('.step-check input').length === 5")
  for (let i = 1; i < 5; i++) {
    await evaluate(`document.querySelectorAll('.step-check input')[${i}].click()`)
    await until(`document.querySelectorAll('.step-check input')[${i}].checked && !document.querySelectorAll('.step-check input')[${i}].disabled`)
  }
  await until("document.querySelector('[data-roadmap-percentage]')?.textContent === '100%'")
  await load('Page.reload'); await until("document.querySelector('[data-roadmap-percentage]')?.textContent === '100%'")
  await evaluate("[...document.querySelectorAll('.roadmap-filters button')].find(b=>b.textContent==='Remaining').click()")
  assert.ok((await evaluate('document.body.innerText')).includes('No remaining milestones.'))
  await go('/dashboard/career-analytics'); await until("document.querySelector('[data-roadmap-percentage]')?.textContent === '100%'")
  await go('/dashboard/learning-roadmap'); await until("Boolean(document.querySelector('.roadmap-editor'))")
  await evaluate("document.querySelector('.roadmap-editor').open=true")
  await fill('roadmap-target', 'Data Analyst'); await fill('roadmap-skills', 'SQL')
  await click('Replace roadmap'); await until("document.querySelector('[data-roadmap-percentage]')?.textContent === '0%'")
  assert.equal(await evaluate("document.querySelectorAll('.step-check input').length"), 4)
  assert.equal(await evaluate("document.querySelectorAll('.step-check input:checked').length"), 0)
  await load('Page.reload'); await until("document.querySelectorAll('.roadmap-week').length === 4")
  assert.equal(await evaluate("document.querySelector('[data-roadmap-percentage]').textContent"), '0%')
  assert.equal(await evaluate("document.querySelector('.roadmap-skill strong').textContent"), 'SQL')
  await go('/dashboard/career-analytics'); await until("document.body.innerText.includes('0 of 4 steps completed')")
  assert.equal(await evaluate("document.querySelectorAll('.roadmap-milestones input').length"), 0, 'analytics remains read-only')
  await go('/dashboard/learning-roadmap'); await until("Boolean(document.querySelector('.roadmap-editor'))")
  await evaluate("document.querySelector('.roadmap-editor').open=true")
  await fill('roadmap-target', 'A'.repeat(120)); await fill('roadmap-skills', ['Testing', 'JavaScript', 'SQL', 'Accessibility', 'X'.repeat(80)].join(', '))
  await click('Replace roadmap'); await until("document.querySelectorAll('.roadmap-week').length === 8")
  await command('Emulation.setDeviceMetricsOverride', { width: 320, height: 844, deviceScaleFactor: 1, mobile: true })
  await until("document.querySelector('.sidebar').getBoundingClientRect().right <= 1")
  assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true)
  await command('Emulation.clearDeviceMetricsOverride')
  console.log('PASS complete roadmap, refresh persistence, replacement resets and analytics synchronization')
  // Provision a verified employer only inside the isolated fixture, never through public registration.
  const employerId = 'eeeeeeeeeeeeeeeeeeeeeeee'
  fixture.users.set(employerId, { id: employerId, name: 'Verified Recruiter', email: 'employer-demo@example.com', password: await require('../../Server/node_modules/bcryptjs').hash('Employer123!', 12), role: 'employer', employerName: 'Presentation Employer', createdAt: new Date() })
  async function signIn(email, password) {
    await click('Sign out'); await until("location.pathname === '/login'")
    await named('email', email); await named('password', password); await click('Sign in')
    await until("location.pathname.startsWith('/dashboard')")
  }
  await go('/dashboard/employer'); await until("document.body.innerText.includes('Employer access required')")
  await signIn('employer-demo@example.com', 'Employer123!')
  await go('/dashboard/employer'); await until("Boolean(document.getElementById('vacancy-title'))")
  await fill('vacancy-title', 'Graduate Web Developer'); await fill('vacancy-location', 'Johannesburg')
  await fill('vacancy-description', 'Join our verified team to build accessible web applications and learn with experienced developers.')
  await fill('vacancy-requirements', 'JavaScript, teamwork and a relevant qualification or project portfolio.')
  await fill('vacancy-deadline', new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 16))
  await click('Save vacancy'); await until("document.body.innerText.includes('Vacancy saved.')")
  const vacancyId = [...fixture.applicationCollections.Vacancy.keys()][0]
  assert.ok(vacancyId)
  await signIn('lecturer-demo@example.com', 'University123!')
  await go('/dashboard/hosted-jobs'); await until("document.body.innerText.includes('Graduate Web Developer')")
  await evaluate("[...document.querySelectorAll('a')].find(a=>a.textContent==='View Details').click()")
  await until("[...document.querySelectorAll('button')].some(button => button.textContent === 'Apply Now')")
  await click('Apply Now'); await until("Boolean(document.getElementById('application-cv'))")
  assert.equal(await evaluate("document.getElementById('application-cv').value"), reusableCvId, 'CV Coach saved content is available for application reuse')
  await evaluate("(() => { const s=document.getElementById('application-cv'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(s,''); s.dispatchEvent(new Event('change',{bubbles:true})); })()")
  await until("Boolean(document.getElementById('application-cv-file'))")
  await chooseCv(cvFiles.docx(), 'Application CV.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '#application-cv-file')
  await until("document.querySelector('.cv-upload-result')?.textContent.includes('Application CV.docx')")
  assert.ok((await evaluate("document.getElementById('application-cv-text').value")).includes('Diploma'))
  const cvPath = resolvePath(artifacts, 'applicant-cv.txt')
  writeFileSync(cvPath, 'Education: Diploma in IT. Skills: JavaScript, testing and teamwork. Experience: built and tested a college website. '.repeat(3) + '<img src=x onerror="window.__unsafe=true">')
  await chooseCv(Buffer.from(cvFiles.sample + '<img src=x onerror="window.__unsafe=true">'), 'applicant-cv.txt', 'text/plain', '#application-cv-file')
  await until("document.getElementById('application-cv-text').value.includes('<img src=x onerror=') && !document.getElementById('application-cv-text').disabled")
  await fill('application-cover', 'I would like to contribute my JavaScript project experience, testing practice and teamwork skills to this graduate developer role.')
  await click('Review application'); await until("document.body.innerText.includes('Review your application')")
  assert.equal(fixture.applicationCollections.Application.size, 0, 'review never submits automatically')
  assert.equal(await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent==='Submit application').disabled"), true)
  await evaluate("document.querySelector('.application-consent input').click()")
  await click('Submit application'); await until("document.body.innerText.includes('Application Submitted Successfully')")
  const submitted = [...fixture.applicationCollections.Application.values()][0]
  assert.match(submitted.reference, /^RT-[A-F0-9]{16}$/)
  assert.ok((await evaluate('document.body.innerText')).includes(submitted.reference))
  await go('/dashboard/my-applications'); await until(`document.body.innerText.includes('${submitted.reference}')`)
  assert.ok((await evaluate('document.body.innerText')).includes('submission unverified'))
  await click('View application'); await until("document.body.innerText.includes('Applicant and saved profile')")
  await evaluate("document.querySelector('.application-snapshot details').open=true")
  assert.ok((await evaluate('document.body.innerText')).includes('<img src=x onerror='))
  assert.equal(await evaluate('Boolean(window.__unsafe)'), false)
  await command('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false })
  await roadmapScreenshot('applications-desktop.png')
  await command('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
  await until("document.querySelector('.sidebar').getBoundingClientRect().right <= 1")
  assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true)
  await roadmapScreenshot('applications-mobile.png')
  await command('Emulation.clearDeviceMetricsOverride')
  await load('Page.reload'); await until(`document.body.innerText.includes('${submitted.reference}')`)
  await signIn('employer-demo@example.com', 'Employer123!')
  await go('/dashboard/employer'); await until(`Boolean(document.getElementById('status-${submitted._id}'))`)
  await evaluate(`(() => { const input=document.getElementById('status-${submitted._id}'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(input,'Interview'); input.dispatchEvent(new Event('change',{bubbles:true})); })()`)
  await until("document.body.innerText.includes('Application status updated.')")
  await click('Review applicant'); await until("document.body.innerText.includes('Applicant and saved profile')")
  await click('Edit vacancy')
  await evaluate("(() => { const s=document.getElementById('vacancy-status'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(s,'closed'); s.dispatchEvent(new Event('change',{bubbles:true})); })()")
  await click('Save vacancy'); await until("document.body.innerText.includes('Vacancy saved.')")
  await signIn('lecturer-demo@example.com', 'University123!')
  await go('/dashboard/my-applications'); await until("document.body.innerText.includes('Interview')")
  await go(`/dashboard/hosted-jobs/${vacancyId}`); await until("document.body.innerText.includes('Applications are closed for this vacancy.')")
  console.log('PASS verified employer vacancy creation/closure, text CV import, application review/receipt, tracking, status updates and responsive private details')
  assert.deepEqual(failures, [])
  assert.ok(!requests.some(r => /\/realtime\/sessions/.test(r)))
  console.log('PASS safe API failure, saved feedback deletion, no paid Live Voice session requests or browser exceptions')
  console.log(`PASS ${productionProxy ? 'built production HTTPS proxy' : 'platform'} browser integration: real Express routes, mocked MongoDB and AI; no paid requests.`)
  }
} finally {
  if (socket?.readyState === WebSocket.OPEN) await command('Browser.close', {}, null).catch(() => {})
  socket?.close(); browser.kill(); vite?.kill(); await proxy?.close(); await fixture?.close()
}
