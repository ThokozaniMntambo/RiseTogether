# RiseTogether

For Vercel + Render production setup, required private environment variables and the public acceptance checklist, see [DEPLOYMENT.md](DEPLOYMENT.md). Deployment readiness is prepared; a public deployment has not yet been verified.

Learning Roadmap now includes completion, weekly and skill charts plus a filterable milestone timeline. Career Analytics reuses this current-plan view alongside saved-feedback activity. See [LEARNING_ROADMAP.md](LEARNING_ROADMAP.md) for data definitions and verification.

Hosted vacancies now support private in-app applications, employer review/status updates and My Applications tracking. Adzuna remains an external application flow. See [APPLICATIONS.md](APPLICATIONS.md) for verified employer provisioning, the required backend document-encryption key, API and limitations.

Voice Interview supports approved 5/10-minute options, connection/microphone status, timing and completion feedback. It is mocked-test verified; live activation remains blocked by operator configuration, expired credentials and exhausted reservation capacity. See [VOICE_FINALIZATION.md](VOICE_FINALIZATION.md) for exact checks and activation steps.

A career readiness platform for South African students and graduates, built with React, TypeScript, Express and MongoDB. All five modules have usable routes: Career Coach, CV Coach, Text Interview Coach, Learning Roadmap and Career Analytics. The roadmap is a transparent planning template, not AI-generated course advice. Analytics reports saved activity and self-reported learning progress, not employability predictions.

## Run the complete application

Use Node.js 22.12+ or a compatible newer LTS and a reachable MongoDB database. Run from the repository root:

```powershell
cd Server
npm ci
Copy-Item .env.example .env
```

Edit `Server/.env` locally. Set `MONGODB_URI`, a unique random `JWT_SECRET` of at least 32 characters and `CLIENT_ORIGIN=http://localhost:5173`. Do not commit the file. Set `OPENAI_API_KEY` only on the server if live AI is required. Missing AI credentials leave accounts, profiles, saved feedback, roadmap and analytics usable; generation returns a configuration error. Keep `REALTIME_ENABLED=false`.

```powershell
# Terminal 1, in Server
npm run dev

# Terminal 2, from the repository root
cd Client
npm ci
npm run dev
```

Open http://localhost:5173. The API starts on port 5000 after MongoDB connects. Vite proxies `/api` to that API. `npm start` in Server runs without watch mode. Do not mix localhost and 127.0.0.1 for normal application use.

For production, run `npm run build` in Client, serve `Client/dist` with SPA fallback, and reverse-proxy `/api` to the server on the same HTTPS origin. Set `NODE_ENV=production` and an exact HTTPS `CLIENT_ORIGIN` without a trailing slash. Vite preview does not provide the development API proxy. `VITE_API_URL` is optional public configuration, never a place for secrets.

## Features and persistence

- Account registration, login, protected navigation and account profile editing. Passwords use bcrypt; sessions use seven-day HTTP-only JWT cookies.
- Career Coach supports a conversation and a button to load your saved profile into an editable draft. Only sending the message calls AI. Recent chat context is transient. Save a useful reply explicitly to keep it.
- CV Coach accepts pasted text or private PDF/DOCX/TXT uploads up to 5 MiB, with backend extraction and an editable preview. Analysis provides structured feedback, grounded bullet rewrites and skill gaps. Reviewed text can be saved privately and reused in hosted applications; original files are discarded. See [CV_UPLOADS.md](CV_UPLOADS.md).
- Text Interview Coach generates five questions, collects five answers and evaluates them with per-answer feedback and an overall practice score. Generation and evaluation are separate AI requests. Unfinished questions and answers remain transient.
- Learning Roadmap prefills your target from your profile and skills from the latest saved CV feedback when available. Review the skills, generate a weekly template and mark steps complete. It makes no AI call. Replacing a plan replaces its completion marks.
- Career Analytics counts your saved career/CV/interview feedback, shows profile completion and completed roadmap steps. Empty accounts show zeros. Repeated saves count separately; deletion reduces counts. No fabricated readiness score is displayed.
- Saved feedback is opt-in. It survives refresh and logout/login and can be deleted individually. The history view shows the latest 30 saved results across modules. Raw CVs and interview answers are never saved by this feature; feedback itself may contain excerpts or personal information. Review it before saving. Profile and roadmap are stored until administratively removed; self-service account deletion is not implemented.

AI text is rendered as plain React text, including saved content, without interpreting HTML or executing generated links. AI advice and scores can be wrong and are not employer assessments. Confirm important requirements with official institutions.

## Security and spending

JWT validation restricts algorithms and validates user IDs. Logout increments an account session version, invalidating that account's existing sessions, including copied cookies. Historical users and JWTs without a version use version zero. This also signs out other browsers for the same account. Replayed old logout tokens cannot invalidate a newer session.

All workspace reads and writes derive ownership from the authenticated account. Arbitrary user IDs and profile fields are rejected. Requests use JSON size limits, string bounds, schema validation, Helmet, exact-origin mutation checks, cross-site fetch rejection and rate limiting. Authenticated API responses disable caching. CV uploads use a separate bounded multipart endpoint with isolated backend extraction; see [CV_UPLOADS.md](CV_UPLOADS.md).

Startup validates database URI, JWT secret, exact origin, port and quota values. Production requires an HTTPS origin. Database operations have bounded selection/socket/query timeouts and buffering is disabled at application startup. Application errors return safe JSON; credentials, CVs and provider error bodies are not returned or logged by provider handlers. Password reset, email verification and self-service account deletion remain limitations.

Existing shared AI limits are unchanged:

| Setting | Default |
| --- | --- |
| `AI_USER_HOURLY_LIMIT` | 3 attempts per user per UTC hour |
| `AI_USER_DAILY_LIMIT` | 5 attempts per user per UTC day |
| `AI_MAX_REQUESTS` | 20 lifetime attempts across users |
| `AI_BUDGET_USD` | $3.00 lifetime estimated reservation ceiling |
| `AI_REQUEST_RESERVE_USD` | $0.10 per ordinary provider attempt |

All coaches and route aliases use the existing `aiusages` records, including `career-coach:global-budget:v1`. Atomic reservations fail closed on database/configuration errors. Failures and timeouts consume reservations; the provider may still charge. No automatic retries or refunds occur. Do not reset usage records to make a demonstration work. These reservations are estimates, not provider billing telemetry. Model configuration must be verified against current provider access and pricing before live use; this completion work did not verify or change existing model defaults or spending limits.

Provider requests have a 45-second timeout, bounded output and `store: false`; client generation requests allow 65 seconds. Distinct error codes cover timeout, refusal, throttling, invalid configuration and exhausted credits. `store: false` does not promise zero provider retention. See [OpenAI API data controls](https://developers.openai.com/api/docs/guides/your-data).

Live Voice remains a restricted feature, disabled by default, with strict quotas and operator-approved 5/10-minute limits. No paid live audio session has been verified. See [REALTIME_INTERVIEW.md](REALTIME_INTERVIEW.md) for its separate authorization and configuration requirements. Browser speech services also require manual privacy and microphone testing.

## API

All workspace and coaching endpoints require the session cookie. Mutation origin checks apply to all API routes.

| Method | Path | Request / response |
| --- | --- | --- |
| GET | `/api/health` | Public API/database status |
| POST | `/api/auth/register` | `{name,email,password}` ? `{user}` |
| POST | `/api/auth/login` | `{email,password}` ? `{user}` |
| GET | `/api/auth/me` | `{user}` |
| POST | `/api/auth/logout` | Revoke account sessions and clear cookie |
| POST | `/api/ai/career-coach` | `{message,history?}` ? `{reply}`; legacy profile reports remain supported |
| GET | `/api/career-coach/sessions` | Latest 10 account-owned legacy reports |
| POST | `/api/ai/cv-coach` | `{cv,jobDescription?}` ? `{analysis}` |
| POST | `/api/ai/interview-coach/questions` | `{jobTitle,company?,interviewType}` ? `{questions,interviewToken}` |
| POST | `/api/ai/interview-coach/evaluate` | `{interviewToken,answers}` ? `{evaluation}` |
| GET | `/api/workspace` | `{workspace}` or `{workspace:null}` |
| PUT | `/api/workspace/profile` | Education/goals required; optional interests/skills/experience/constraints ? `{workspace}` |
| POST | `/api/workspace/roadmap` | `{target,skills:[...]}` ? `{workspace}`; replaces current plan |
| PATCH | `/api/workspace/roadmap/steps/:index` | `{completed:boolean}` ? `{workspace}` |
| GET | `/api/workspace/results` | `{results:[...]}`; latest 30 |
| POST | `/api/workspace/results` | `{kind:career|cv|interview,result}` ? `{result}`; validates shape, does not attest provider provenance |
| DELETE | `/api/workspace/results/:id` | Delete own result; foreign/missing IDs return 404 |
| GET | `/api/workspace/analytics` | `{saved:{career,cv,interview},learning:{total,completed},profileComplete}` |

## Automated verification

```powershell
# From repository root
cd Server
npm test

cd ../Client
npm test
npm run lint
npm run build
npm run test:e2e
```

`npm test` in Server runs HTTP integration and service/unit tests with database/provider mocks. Client tests cover interview/voice state, validation, lifecycle and themes. `npm run build` includes TypeScript checking. `npm run test:e2e` starts its own Vite process on 127.0.0.1:5182 and an ephemeral Express fixture, then drives installed Chrome/Chromium/Edge. Set `CHROME_PATH` if your browser is elsewhere. It exercises real React components and Express routes, with in-memory database adapters and mocked provider output. Browser launch may require sandbox permission. It does not load `.env`, start paid sessions, access Atlas or verify real provider responses. Screenshots are under `Client/node_modules/.tmp/platform-ui`.

See [HANDOVER.md](HANDOVER.md) for results, exact changes, remaining limitations, lecturer demonstration and manual checks. [ARCHITECTURE.md](ARCHITECTURE.md) documents collections, ownership and data flow.


### Local development AI testing

Set these backend variables in `Server/.env`, then restart the API:

```dotenv
NODE_ENV=development
AI_DEV_TEST_MODE=true
AI_DEV_TEST_USER_IDS=YOUR_AUTHENTICATED_ACCOUNT_MONGODB_ID
```

`AI_DEV_TEST_USER_IDS` is a comma-separated list of existing account IDs (available from `/api/auth/me` while signed in). An empty list grants no exceptions. Use localhost or 127.0.0.1 for both the browser and API. The API binds to 127.0.0.1 when this mode is configured. Remote connections, forwarded/proxied requests, nonlocal hosts/origins, and accounts outside this list retain normal limits. Production and all other NODE_ENV values always enforce limits even if the flag is true. Keep all OpenAI keys in backend environment variables; never put them in VITE variables.

The dashboard displays a yellow DEVELOPMENT TEST MODE notice when the backend confirms this account qualifies. Career Coach, CV Coach and Text Interview Coach share this local text-testing exception. Live Voice and its feedback retries always enforce normal quotas. Learning Roadmap and Career Analytics currently use local data, so no provider quota exception is needed there. Authentication, authorization, CSRF protections, route rate limits, voice allowlists, provider spending-cap confirmation and model/reservation validation remain enforced. Live Voice supports server-approved 5- or 10-minute durations; failed sessions are not automatically retried. See VOICE_FINALIZATION.md for activation blockers and operator actions.

Only internal dollar and request-count ceilings are relaxed. Reservations continue to increment the existing records, including test usage; historical records are never reset or removed. Consequently normal limits can remain exhausted after disabling this mode. Database failures still block requests. Provider billing, credits and spending limits remain unchanged: requests can cost money and can fail at provider limits. This is not free or unlimited API usage.

To disable, set `AI_DEV_TEST_MODE=false` (or remove it), clear `AI_DEV_TEST_USER_IDS`, and restart the API. No database migration or reset is required. No provider calls are needed to run the automated tests.
