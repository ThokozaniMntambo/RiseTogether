# Job Search presentation guide

## Configuration

Add these server-only settings to `Server/.env`:

```dotenv
JOBS_PROVIDER=adzuna
ADZUNA_APP_ID=your-adzuna-app-id
ADZUNA_APP_KEY=your-adzuna-app-key
```

The local provider setting is already `adzuna`. Credentials were absent during implementation; add your own values locally, never in chat, React, VITE_ variables or Git. `.env` is ignored. Keep the existing MONGODB_URI, JWT_SECRET, CLIENT_ORIGIN and AI settings unchanged. Sign-in and saving still require the existing MongoDB connection; search itself uses no database.

Official reference: [Adzuna search documentation](https://developer.adzuna.com/docs/search). The server requests `https://api.adzuna.com/v1/api/jobs/za/search/{page}` using `what`, `where`, employment flags and 12 results per page. No extra dependencies were installed.

## Start

From the repository root, in separate PowerShell terminals:

```powershell
cd Server
npm start
```

```powershell
cd Client
npm run dev
```

Open the Vite URL, normally http://localhost:5173, sign in and select Job Search at `/dashboard/job-search`. Restart the backend after changing `.env`; refresh the browser afterward.

## Single live verification request

After adding credentials, run from `Server`:

```powershell
node scripts/checkAdzuna.js
```

This makes exactly one search request for Software Developer in Johannesburg. It prints only provider, match counts, application-link validity and supplied field names. It never prints credentials or request URLs. It exits with an actionable message if credentials are missing or Adzuna fails. Automated tests mock Adzuna and do not use this script.

## Presentation sequence

1. Show the Adzuna attribution banner. Explain that these are external South African vacancies and availability changes.
2. Search **Software Developer**, select **Johannesburg**, then open **View details**. Show company, description excerpt, employment type, publication date and salary when supplied.
3. Use **View vacancy / apply via Adzuna** to open the original provider redirect in a new tab. Applications happen externally.
4. Save a vacancy. Check **Saved jobs**, refresh, check Saved jobs again and remove it. Saved snapshots persist across searches and backend restarts, scoped to the signed-in account.
5. Clear filters, search **Data Analyst** in **Cape Town**, then **IT Support** in **Durban**. Try **graduate** in **Pretoria**, or select the Graduate experience filter. Clear restrictive filters if no results appear; never promise a fixed vacancy count.
6. Clear filters and show **Next page** / **Previous page** on a broad search. Search a nonsense keyword to show the empty state.
7. If Adzuna is unavailable, show the explicit error and **Try again**. There is no automatic fictional fallback.
8. Navigate back to the existing coaching modules.

## One-setting rollback

Change only this line in `Server/.env`:

```dotenv
JOBS_PROVIDER=demo
```

Restart the backend and refresh the browser. All original 18 fictional listings, combined filters, details and saving remain available with clear demonstration labels and no application links. To restore live mode set `JOBS_PROVIDER=adzuna` and restart. IDs use `demo-...` and `adzuna-...`; saved records remain in the account when switching, and the saved-results view shows only the selected provider. The checkbox count includes saved IDs from both providers.

## Restore point and scope

Before editing, a ZIP archive with 108 verified entries was created at:

`C:/Users/THOKOZ~1/AppData/Local/Temp/RiseTogether-before-adzuna-20261106-095433.zip`

It contains tracked and untracked source files, the pre-change Git diff and HEAD reference. Environment files were excluded. Existing unrelated uncommitted changes were preserved. For source recovery, extract to a separate folder and copy only the Job Search files you intend to restore. Normal presentation rollback needs only the provider setting above.

Integration changes are limited to Job Search services/routes/model/UI, job configuration examples, job tests/browser test and this guide. The original catalogue is retained verbatim in `Server/services/demoJobs.js`. No AI features, authentication code, MongoDB credentials or usage caps were changed by this integration.

## Reliability and limitations

- Server-side credentials and requests only; no direct Adzuna requests from React, no polling, 200 ms search debounce, cancellation of superseded browser requests.
- Eight-second request timeout; identical requests share an in-flight call; successful results cache for 60 seconds, bounded to 100 queries. A 429 triggers a one-minute cooldown. Failures remain explicit and are never replaced with demo data.
- Search records are cached for 30 minutes, bounded to 1,000 jobs. Saving accepts only server-fetched jobs in that cache, never client-supplied job content. Search again if a save reports that its cache has expired. Saved snapshots remain viewable even after cache expiry, but vacancies can expire externally.
- Title and a valid Adzuna application URL are required. Unsafe/malformed records are omitted, so rendered page counts may be lower than the provider total. Only HTTP(S) URLs on Adzuna domains without embedded credentials or alternate ports are accepted. The supplied redirect is preserved; final employer availability is outside this app's control.
- Missing company/location/employment fields are marked as not supplied. Missing dates, qualifications and skills are not invented. Salary values use ZAR with predicted values labeled as estimates; no pay period is invented.
- Adzuna supplies description excerpts, not full descriptions. Experience is a keyword approximation: Graduate adds graduate, Entry-level adds junior, and Student / Intern adds intern. It is not a verified experience classification. Saved-list filtering uses those words locally against snapshots, so it can differ from Adzuna's search ranking.
- Location dropdown includes Johannesburg, Pretoria, Cape Town and Durban. API location search also accepts other text locations. Live pagination is bounded to pages 1-999. Adzuna subscription limits still apply.
- Authentication, existing CSRF protections and per-user saved-job ownership remain in place. Saved snapshots extend the existing collection without requiring a data migration. Automated persistence checks use in-memory adapters; confirm Atlas save/remove in the running app before presenting.
- Cache is per server process and clears on restart. Full-text qualification extraction, guaranteed vacancy freshness and distributed caching are outside this prototype.

## Validation

From `Server`: `npm test`. From `Client`: `npm test`, `npm run build`, `npm run lint`, `npm run test:e2e`.

The full backend suite passed 116/116 tests and frontend suite passed 84/84 tests. TypeScript/Vite production build passed. Lint reported existing categories of warnings and zero errors. Tests cover valid Adzuna responses, missing credentials, timeouts, rate-limit cooldown, keyword/location/type/experience parameters, pagination, cache expiry and deduplication, safe URLs, missing fields, malformed responses, authenticated routes, saving/removing, provider isolation and switching, and existing platform behavior.

The platform browser suite also covers demo Job Search plus registration, profile, all text coaching modules, roadmap, analytics and logout/login. The expanded browser check passed and exercises mocked live attribution, salary display, application URL, pagination, saved snapshots, refresh and removal. Browser execution may require permission to launch Chrome outside the sandbox.

Live verification is pending local Adzuna credentials. No actual Adzuna request has been made yet. No automated test calls paid AI services or Atlas.
