# RiseTogether production deployment

## Public portfolio

The root Render blueprint is for a separate recruiter demo. It uses a single Node service and the same-origin Vercel proxy. Nothing is provisioned by editing this repository.

1. Use a separate MongoDB replica set or Atlas deployment with credentials limited to risetogether_demo. The API creates indexes and seeds fictional records on session creation. Never point this service at personal data. Index creation and transactions must be supported.
2. Retain PORTFOLIO_MODE=true, MONGODB_DB_NAME=risetogether_demo, JOBS_PROVIDER=demo, AI_DEV_TEST_MODE=false, REALTIME_ENABLED=false and DEMO_LIVE_AI=false. Supply MONGODB_URI, a unique random JWT_SECRET of at least 32 characters, and the exact public HTTPS CLIENT_ORIGIN in Render. No AI, voice, application encryption or jobs keys are required here. Omit DNS_SERVERS for system DNS.
3. Keep the Vercel root at Client and VITE_API_URL at /api. Once a real Render service exists, set RENDER_API_ORIGIN in your local shell to its HTTPS origin without a trailing slash. Run npm run configure:render from Client, review the generated vercel.json diff and include that change in the approved source before deployment. The current placeholder intentionally prevents a Vercel build.
4. Check /api/ready and /api/config through the proxy. Verify secure host-only rt_demo cookies, rejected cross-site writes, expiry, reset, logout, blocked registration and independent browser profiles. Check TRUST_PROXY_HOPS against the actual forwarding chain and direct backend access. The network limiter allows five starts per hour per IP per process. Restarts clear it. Use shared edge limits before scaling beyond one instance.
5. For local portfolio testing supply the same flags to a separate server process with an isolated MongoDB replica set and development origin. The project .env may contain personal settings. Avoid inheriting credentials. The Explore Demo actions appear only when /api/config reports portfolio mode.

### Optional live text coaching

Leave this off for the public preview. Enabling it requires DEMO_LIVE_AI=true, a server-only OPENAI_API_KEY, OPENAI_MODEL, OPENAI_CV_MODEL and OPENAI_INTERVIEW_MODEL all set to gpt-4.1-mini, plus explicit AI_MAX_REQUESTS, AI_BUDGET_USD and AI_REQUEST_RESERVE_USD. Review actual model availability and worst-case pricing before enabling. The template reserves $0.10 per call with 50 calls and $5 total. These are cumulative reservation limits, not a provider invoice guarantee.

The server atomically reserves one global and one session request before generation. Failed, interrupted or uncertain calls consume the reservation and never retry automatically. If a process crashes during generation the session stays locked to samples until expiry. Reset keeps the original expiry and consumed allowance. Logout revokes access immediately. MongoDB TTL cleanup runs asynchronously. Voice, uploads and real submissions stay disabled.

### Test commands

Use Node 24. Run npm test in Server and npm run lint, npm test, npm run build, npm run test:demo and node test/platform-browser.mjs --production-proxy in Client. Database tests start disposable loopback MongoDB replica sets. Set MONGOMS_SYSTEM_BINARY to a local mongod executable or allow the test harness to download MongoDB 8.0.19. Ensure the temporary drive has sufficient space. Browser tests use headless Chrome or Edge and a local test certificate.

## Private application reference

The following account and provider instructions describe the separate full application. Set PORTFOLIO_MODE=false and an explicit MONGODB_DB_NAME for that service. Confirm the location of existing accounts before switching databases. Keep the original database intact until a separate migration is approved.


Status: deployment readiness implemented locally. No hosting resource has been created, no paid setting changed, and no public URL verified. Creating a service/project or publishing requires the owner's approval. Existing uncommitted work must be included in the reviewed deployment source; nothing here commits or pushes it automatically.

## Architecture and authentication

```text
Browser --HTTPS--> Vercel (Client/dist)
                    /api/* --HTTPS rewrite--> Render (Server/Server.js) --> MongoDB Atlas
                                                                      --> OpenAI / Adzuna
Browser --WebRTC audio--> OpenAI
Render --outbound WSS sideband--> OpenAI
```

Vercel project root is `Client`. Its `vercel.json` proxies `/api/:path*` first, then provides React Router's `/index.html` fallback. Existing assets are served by Vercel. Keep `VITE_API_URL=/api`; never use the Render URL as the browser API base. Production builds reject another API base. Vercel builds also reject the unconfigured Render hostname placeholder.

The backend sets a host-only `rt_session` cookie without a Domain attribute: `HttpOnly; Secure; SameSite=Lax; Path=/`, seven-day lifetime. Through the rewrite it belongs to the browser-facing Vercel hostname. The proxy must preserve Cookie, Set-Cookie, Origin and Sec-Fetch-Site. Do not change cookies to SameSite=None or loosen CORS to work around configuration mistakes. Logout clears the same cookie and revokes account sessions.

`CLIENT_ORIGIN` is the exact canonical frontend HTTPS origin, without a trailing slash or path. Existing foreign-origin and cross-site mutation rejection stays enabled. Preview deployments on another hostname deliberately cannot mutate this production backend; use the canonical URL, or a separate preview backend with its own exact origin. Never allow all `*.vercel.app` origins. A direct browser connection to the unrelated Render hostname is not the supported authentication flow.

`TRUST_PROXY_HOPS=1` trusts only the nearest ingress hop. Do not set Express trust proxy to `true` or blindly increase the hop count to find the original browser IP. Vercel and Render introduce multiple hops and the Render origin is also directly reachable. With the conservative setting, unauthenticated rate limits can group Vercel traffic by proxy IP. Verify actual forwarding behavior in staging before changing this policy; authenticated workspace/voice limits already use account IDs. The cookie's Secure flag and CSRF checks do not depend on forwarded protocol/host values.

## 1. Prepare accounts and source, without publishing yet

1. Connect the intended Git repository to your Vercel and Render accounts. Review which existing modified and untracked application files belong in the deployment commit. Include the existing jobs/workspace files, tests and both lockfiles. Do not reset the working tree or commit `.env` files.
2. Choose a stable frontend project hostname, such as `https://YOUR-PROJECT.vercel.app`, and the Render service name. These examples are placeholders, not deployed URLs.
3. Decide on the Render plan. `render.yaml` explicitly uses the free plan, one instance and automatic deploys off; it does not create a service by itself. Free instances sleep after inactivity, so allow for cold starts. Any paid plan change needs separate approval.
4. After deployment approval, use the following dashboard settings. Creating a project/service may immediately trigger its initial deployment even with automatic deploys disabled.

## 2. Configure MongoDB Atlas

Use the verified private application database only for the private service. In Atlas Database Access, use an application database user with the required permissions on the RiseTogether database. Copy the connection URI privately into Render's `MONGODB_URI`; URL-encode special characters in credentials. Do not paste the URI into a ticket, source file, frontend variable or deployment log.

In Atlas Network Access, add the outbound IP addresses/ranges shown for the selected Render service/region. Your laptop's allowed IP does not authorize Render. Verify that the cluster is running and not paused. Do not broaden network access automatically; the owner must make this account-level change.

The current local entrypoint includes its existing DNS workaround; Phase 5 leaves it and `DNS_SERVERS` support unchanged. Review the deployed entrypoint's resolver behavior during hosting acceptance checks. `mongodb+srv://` needs working SRV/TXT resolution plus TLS connectivity to Atlas. TLS verification remains enabled. `DNS_SERVERS` controls Node's DNS resolver used for SRV lookups, not every OS hostname lookup. Preserve the working local configuration.

CV uploads are processed on Render through the same `/api/*` rewrite, with no new environment variables or storage bucket. Use Node 24 and the committed server lockfile. See [CV_UPLOADS.md](CV_UPLOADS.md) for extraction limits, private text storage and public-host acceptance checks. Phase 5 was tested through a local production-style HTTPS proxy, not a deployed public service.

Startup validates configuration and connects to MongoDB before listening, with a 10-second server-selection timeout and a 20-second socket timeout. Mongoose buffering is disabled and queries have a default 10-second maximum. Startup logs never print raw connection errors. These settings do not migrate or clear existing records.

## 3. Deploy the backend on Render, after approval

Create a separate private Web Service manually with the following settings. The root blueprint is reserved for the public demo.

| Setting | Value |
| --- | --- |
| Source | Reviewed repository and deployment branch |
| Root directory | `Server` |
| Runtime | Node |
| Node version | `NODE_VERSION=24.13.0` (local tested version; review future patch updates) |
| Build command | `npm ci --omit=dev` |
| Start command | `npm start` (`node Server.js`) |
| Port | Render-provided `PORT`; do not override with localhost or 5000 |
| Health check | `/api/ready` |
| Instances | One |
| Automatic deploy | Off |

The server binds `0.0.0.0` outside local development test mode. `GET /api/ready` returns 200 only while Mongoose reports connected, otherwise 503. It is a connection-state readiness check, not a database read/write transaction or provider billing check. Existing `/api/health` remains a liveness/status endpoint; it can return 200 with `database: disconnected`, so do not use it as the Render readiness gate.

Set the backend environment variables below before the first deployment. Initially keep `REALTIME_ENABLED=false`. Wait for a successful build and readiness check, then open `https://YOUR-SERVICE.onrender.com/api/ready` and confirm `{"status":"ready"}`. An unknown `/api/...` path should return JSON 404, not React HTML. Record the actual backend URL.

## 4. Deploy the frontend on Vercel, after approval

1. In `Client/vercel.json`, replace **only** `REPLACE-WITH-YOUR-RENDER-SERVICE` with the actual Render service hostname prefix. The full destination must be `https://YOUR-SERVICE.onrender.com/api/:path*`. Keep the `/api` prefix and the rewrite order. Use the service's HTTPS URL directly, without redirecting to another host.
2. Create/import the frontend project using the reviewed source branch. Set Root Directory to `Client`, Framework to Vite, Node.js to 24.x, Install Command to `npm ci`, Build Command to `npm run build`, Output Directory to `dist`. The committed configuration supplies the commands and rewrites.
3. Set only the public `VITE_API_URL=/api`, or leave it unset. Remove any old absolute API URL. Do not add MongoDB, JWT, Adzuna or OpenAI credentials to Vercel. `VITE_*` variables are public build inputs.
4. Confirm Render's `CLIENT_ORIGIN` exactly matches this project's canonical production URL. If Vercel assigns a different hostname, update Render and redeploy the backend before authentication testing. Do not use a temporary preview URL for the final demo.
5. Publish only after approval, then test the real frontend URL as described below. Keep deployment protection settings appropriate for the intended public presentation; changing account settings requires the owner's action.

The external rewrite provides the same-origin API; Vite's local proxy is not used in production. API responses carry `Cache-Control: no-store`, including errors and auth responses. Do not enable CDN caching on authenticated APIs. Vercel documents a 120-second proxied-origin response timeout; current ordinary provider requests use 45 seconds and the coaching client allows 65 seconds. Render cold starts can still exceed client timeouts: verify readiness before the presentation and retry deliberately rather than increasing costs or silently retrying AI calls.

## Backend environment variables

Enter secrets directly in Render's environment UI. Values below are descriptions/defaults, never actual credentials. Do not copy the local `.env` wholesale: it currently contains development-only settings and a different budget policy.

| Variable | Production requirement / default |
| --- | --- |
| `NODE_ENV` | Required: `production` |
| `NODE_VERSION` | Render runtime: `24.13.0`; Vercel select 24.x |
| `PORT` | Supplied by Render; local fallback 5000 |
| `MONGODB_URI` | Required secret: existing Atlas URI/database |
| `JWT_SECRET` | Required secret: unique random value at least 32 characters; keep stable across deploys. Changing it invalidates sessions. |
| `APPLICATION_DATA_KEY` | Required for private CV/direct-application storage: separate random 32-byte key encoded as base64. Keep stable and backed up; see `APPLICATIONS.md`. |
| `CLIENT_ORIGIN` | Required exact public frontend HTTPS origin, no trailing slash |
| `TRUST_PROXY_HOPS` | Render starting policy `1`; local default `0`; accepted integers 0–3 |
| `DNS_SERVERS` | Omit on Render; optional comma-separated resolver IPs for diagnosed DNS issues |
| `OPENAI_API_KEY` | Secret, required for live text coaching and voice feedback; accounts/roadmaps remain usable without it |
| `OPENAI_MODEL` | Existing Career Coach default `gpt-5.6-terra`; verify project access and pricing before live use |
| `OPENAI_CV_MODEL` | Existing default `gpt-4.1-mini` |
| `OPENAI_INTERVIEW_MODEL` | Existing default `gpt-4.1-mini`; voice cost policy requires this reviewed feedback model |
| `AI_USER_HOURLY_LIMIT` | Default 3 attempts/account/UTC hour |
| `AI_USER_DAILY_LIMIT` | Default 5 attempts/account/UTC day |
| `AI_MAX_REQUESTS` | Default 20 lifetime attempts across users; choose an explicitly approved value using existing usage |
| `AI_BUDGET_USD` | Default $3 lifetime estimated reservation ceiling; choose an explicitly approved value using existing usage |
| `AI_REQUEST_RESERVE_USD` | Default $0.10 per ordinary attempt; review when changing models |
| `AI_DEV_TEST_MODE` | Required operational setting `false`; startup rejects `true` in production |
| `AI_DEV_TEST_USER_IDS` | Omit/empty in production |
| `JOBS_PROVIDER` | `adzuna` for real vacancies; `demo` is explicitly fictional |
| `ADZUNA_APP_ID` | Backend credential required for Adzuna |
| `ADZUNA_APP_KEY` | Backend secret required for Adzuna |
| `REALTIME_ENABLED` | Keep `false` for initial rollout; enabling is a separate approved step |
| `OPENAI_REALTIME_API_KEY` | Dedicated backend secret, required only when enabling live voice |
| `REALTIME_ALLOWED_USER_IDS` | Comma-separated approved account IDs; required for voice rollout |
| `REALTIME_PROJECT_HARD_CAP_CONFIRMED` | Default `false`; set true only after operator verification of a provider-enforced cap, not an alert |
| `REALTIME_SESSION_RESERVE_USD` | Required when enabling voice; reviewed minimum $2.75, plus $0.10 feedback from the shared pool |
| `REALTIME_MAX_SECONDS` | Operator-approved ceiling: 300 or 600 seconds. Voice quotas apply in every environment; see `VOICE_FINALIZATION.md`. |

Blueprint `sync: false` fields prompt for private values when first created. Configure optional model/quota settings explicitly in Render's Environment page when needed. No API key is generated by the Blueprint.

The audit found cumulative application reservations above the local budget ceiling and an expired dedicated Realtime key. Production disables the development quota exception, so AI may be blocked even with otherwise valid credentials. Do not delete/reset usage records. Review existing reservations and approve an appropriate application ceiling and provider spending policy separately. Application reservations are not the provider's actual credit balance. No budget or key has been changed during deployment preparation.

## Realtime compatibility and rollout limits

Session setup, heartbeats, end and feedback are short HTTPS API requests through `/api/ai/interview-coach/realtime/...`. The browser's WebRTC audio connects directly to OpenAI; the server opens its outbound WSS sideband from Render. No browser WebSocket tunnel through Vercel is needed. HTTPS allows microphone permission; the user still grants permission and autoplay may require a click. A restrictive campus network can block WebRTC even when HTTPS works.

Render supports outbound WebSockets. Keep a single instance: live session state/transcripts are in process memory, while MongoDB leases support cleanup. A deploy/restart interrupts active interviews and feedback may no longer be available; do not deploy during the demonstration. An always-on paid instance would reduce cold starts but must not be enabled without approval. Existing account allowlists, heartbeat/usage cutoffs and server duration limits remain unchanged.

## Local verification

From the repository root, run these in order (both dependency directories must already be installed):

```powershell
Set-Location Server
npm test
Set-Location ../Client
npm test
npm run lint
npm run build
npm run test:e2e
npm run test:deployment
```

`test:e2e` retains the original Vite/fixture browser flow. `test:deployment` builds first, then runs the same full platform flow against an actual local HTTPS static host and HTTP reverse proxy with `NODE_ENV=production`. Chrome manages the real Secure cookie; API requests are not intercepted by CDP. It checks host-only/HttpOnly/Lax cookie behavior, login/logout, protected deep-link refresh, persistence, API JSON 404s and foreign-origin/cross-site mutation rejection. It uses mocked MongoDB/OpenAI/Adzuna adapters and creates no paid sessions.

The HTTPS test uses a disposable self-signed certificate under ignored `Client/node_modules/.tmp`, without changing the OS trust store. It needs Chrome/Edge (`CHROME_PATH` if not auto-detected), OpenSSL (`OPENSSL_PATH` if not on PATH or at Git for Windows' standard location), and free local ports 5182/5183. Certificate validation is bypassed only in this isolated test browser, never in application code. This is a surrogate for routing/cookie behavior; it cannot certify Vercel/Render's live forwarding implementation.

## Public acceptance checklist (required after approval and actual deployment)

- Confirm both actual HTTPS URLs and `/api/ready` through the Vercel URL return the expected status. Record the tested URLs and date; until then deployment remains unverified.
- Register a presentation account. In browser DevTools verify `rt_session` belongs to the frontend host, is Secure/HttpOnly/Lax with Path=/, has no Render Domain override, and is absent from `document.cookie`. API requests must go to frontend `/api/...`, never a browser request to Render.
- Refresh `/dashboard/profile`, `/dashboard/learning-roadmap` and `/dashboard/interview-coach` while signed in. Verify the app loads, then sign out and revisit a protected deep link: it must redirect to login. Sign in again and confirm saved profile/roadmap/results persist against real Atlas.
- Confirm logout clears the frontend cookie and `/api/auth/me` returns 401 afterwards. Confirm API responses are not CDN cached; no user data should appear in a different account.
- Test real foreign-origin and cross-site mutation rejection without loosening protection. Preview hostnames should fail mutations against production. Unknown API paths must remain JSON 404s.
- Confirm live Adzuna search, details, saved-job refresh and external application links. Confirm empty/error states.
- For Phase 3, configure `APPLICATION_DATA_KEY` privately, verify/provision employer accounts and confirm new unique indexes initialize. Test a hosted vacancy, review/submission, duplicate prevention, private applicant/recruiter reads and status changes against Atlas transactions. See [APPLICATIONS.md](APPLICATIONS.md). External tracking must remain submission-unverified.
- After separately approving AI budget/credentials, make a controlled text coaching request and complete one text interview, save feedback and verify analytics. Do not repeatedly retry a rejected paid request.
- Only after separate voice approval and valid credentials/budget, test microphone permission, audio playback, sideband connection, heartbeat, end/cleanup and feedback on the real public frontend. Phase 4 supports 5- and 10-minute options within the approved server ceiling; see VOICE_FINALIZATION.md for remaining activation blockers.
- Check Render logs for startup/provider errors without copying credential-bearing diagnostics. If readiness is 503 or the process never listens, review private environment settings, Atlas allowlist, cluster state and DNS. Never disable TLS checks.

## Historical preparation verification results

- Server: 119 tests passed, zero failed.
- Client: 89 tests passed, zero failed.
- Lint: completed with eight existing React warnings, no errors.
- TypeScript and production build: passed; existing main-bundle size warning remains (about 579 kB before gzip).
- Original platform browser flow: passed.
- Built production HTTPS proxy browser flow: passed, including real browser cookie management and CSRF rejection. Running the npm browser command inside the restricted sandbox caused Chrome GPU startup failures; the approved run outside that sandbox passed.
- Production artifacts were checked against the locally configured backend credential values: none found. Values were never printed.
- Vercel's unresolved Render-hostname build guard was checked and rejected the placeholder as intended.
- No public URL, real production cookie forwarding, hosted Atlas connectivity or live audio session has been verified in this phase. No provider/hosting settings or usage records were changed.

## Official references

- [Vercel external rewrites](https://vercel.com/docs/routing/rewrites)
- [Vercel proxied-origin timeout](https://vercel.com/changelog/cdn-origin-timeout-increased-to-two-minutes)
- [Render Blueprint specification](https://render.com/docs/blueprint-spec)
- [Render Node version selection](https://render.com/docs/node-version)
- [Render health checks](https://render.com/docs/health-checks)
- [Render WebSockets](https://render.com/docs/websocket)
- [Render free-service limitations](https://render.com/docs/free)
- [Express proxy trust configuration](https://expressjs.com/en/guide/behind-proxies/)
