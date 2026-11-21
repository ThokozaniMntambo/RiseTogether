# RiseTogether hosted vacancies and applications

RiseTogether supports hosted vacancies and direct applications alongside Adzuna search.

## Employer authorization

All public registrations create `seeker` accounts. Existing accounts without a role are also treated as seekers. Request fields or JWT role claims cannot grant employer access: the backend reads the current account role from MongoDB on every authenticated request.

An operator must verify the employer's identity, organization and authority to recruit before granting access. There is no public employer signup or role-changing HTTP endpoint. After verification and explicit authorization, the operator can run from `Server`:

```powershell
node scripts/authorizeEmployer.js EXISTING_ACCOUNT_OBJECT_ID employer "Verified Organization Name"
```

For an administrator use `EXISTING_ACCOUNT_OBJECT_ID admin`; to revoke staff access use `EXISTING_ACCOUNT_OBJECT_ID seeker`. This command changes the real database when run: it is never executed automatically or by tests. It revokes existing sessions, requiring another login. Keep database/operator access restricted. Employer names are bound to the verified account; employers cannot impersonate another organization in vacancy forms. Administrators can manage all hosted vacancies and applications. Employers can manage only vacancies they own and their received applications.

## Private storage setup

Set backend-only `APPLICATION_DATA_KEY` to a separately generated random 32-byte key encoded as standard base64. Generate it using a trusted secret manager, store it privately in Render's environment, and keep a recoverable backup. Never put it in a `VITE_*` variable, source control, chat, screenshots or logs. This phase does not generate or install a real key. Tests use a fixed isolated test key.

CV content and submitted application details (applicant contact/profile snapshot, CV text, cover letter and vacancy snapshot) use AES-256-GCM with a fresh random nonce per document. Missing/invalid encryption configuration fails closed. MongoDB connections retain existing TLS verification and authenticated database access. The key must remain stable: key versioning/rotation is not implemented; replacing it makes existing ciphertext unreadable. Changing the JWT secret does not change this encryption key.

Vacancy metadata, application references/statuses and account/ownership indexes remain normal MongoDB fields. Private content is available only through authenticated, ownership-checked API reads. There are no public document URLs or files written to Render's ephemeral filesystem.

Phase 5 adds authenticated PDF/DOCX/UTF-8 TXT extraction up to 5 MiB with an editable preview; see [CV_UPLOADS.md](CV_UPLOADS.md). Saving still sends reviewed JSON text through the existing CV API: 100–32,000 characters and at most 64 KiB UTF-8. The backend validates it independently, rejects control characters, unknown fields and invalid lengths, and stores encrypted content. JSON bodies remain capped at 192 KiB for CV/application endpoints. Text is displayed through React's escaping, never interpreted as HTML. Original files are discarded; no external bucket is used.

## User workflow

1. Sign in and open Hosted vacancies from the sidebar or the Apply Directly link in Job Search.
2. Select a RiseTogether-hosted vacancy and click **Apply Now**.
3. Confirm your prefilled account name and email. You may upload or paste a CV, select a saved CV, and add a cover letter. Any saved career profile is included for review.
4. Review the server-built snapshot. Explicitly consent to sharing it with the vacancy owner and administrators.
5. Submit. A 201 response and a unique `RT-...` reference are returned only after the MongoDB transaction commits.
6. Open My Applications to see the persisted reference, application date, current status, details and dated status changes. Saved CVs can be deleted there; submitted snapshots are retained independently.

### University presentation

To seed the existing development database, confirm that `Server/.env` or your shell points to your development MongoDB URI. From the repository root:

```powershell
$env:NODE_ENV = 'development'
node Server/scripts/seedDemoVacancies.js --confirm-development
```

The seed inserts eight labelled fictional vacancies with a dedicated fictional administrator. Re-running it keeps existing IDs, data and dates. To use the normal development app, run `npm --prefix Server start` and `npm --prefix Client run dev` in separate terminals after configuring its stable private `APPLICATION_DATA_KEY`.

From the repository root, build and start the isolated demo:

```powershell
$env:VITE_API_URL = '/api'
npm --prefix Client run build
node Server/scripts/demoApplications.js
```

The demo uses the MongoDB URI from your environment or `Server/.env`. It serves the built frontend and API together on loopback port 5187 and creates a fresh `risetogether_demo_*` database with randomized signing and encryption keys scoped to that process. The MongoDB account needs permission to create and write that database, and MongoDB must support transactions. Keep the demo process running throughout the presentation. Use only fictional information. Each new demo process starts with a fresh database and keys.

The runner defaults to the same Google DNS workaround as the regular server. Set `DNS_SERVERS` if your network requires a different resolver.

Open `http://127.0.0.1:5187`, register a fictional student, and sign in. Open **Hosted vacancies → Junior Software Developer → View Details → Apply Now**. For the quickest demo, choose **Apply without a CV** and enter a short sample cover letter. Select **Review application**, tick the consent box, and select **Submit application**. Show the success receipt and reference, then open **My Applications** to show the vacancy with **Submitted · Internal** status. Refresh or sign out and back in to show persistence. To present a fresh submission after rehearsing, use a different fictional student. The demo uses a fictional job feed and no OpenAI credentials. The normal app retains its configured Adzuna integration.

The signed review token is account-bound, expires after 15 minutes and hashes the exact server-built application. A changed CV/profile/cover letter/vacancy or expired token requires another review. Profile and vacancy text are preserved as submission snapshots. A lost network response can be resolved in My Applications; retrying cannot create a second application for the same vacancy.

## Submission integrity and database requirements

MongoDB Atlas replica-set transactions are required for direct submission. A standalone local MongoDB without transaction support cannot submit first-party applications. Startup waits for the new collections and unique indexes using Mongoose `init()`; it never drops or synchronizes away existing indexes. The application database user needs the permissions to create these collections/indexes. Existing models, documents and uncommitted work are preserved.

`Application` has a unique `(user, vacancy)` index plus a unique reference index. The submission transaction reads the active vacancy/deadline, owned CV and saved profile, verifies the review, writes the vacancy counter and inserts the encrypted application. The vacancy write serializes submission against concurrent vacancy edits/closure. A closure that wins the race prevents submission; an application committed before closure remains valid. Failed transactions roll back counters. The real replica-set behavior must still be acceptance-tested against the deployment database before production use; automated HTTP/browser tests use in-memory adapters and transaction rollback fixtures.

Application statuses are Submitted, In Review, Interview, Rejected and Offer. Only the owning verified employer or an administrator may update them. Every successful change records status, time and actor internally; applicants receive status/time without other account identifiers. All allowed statuses are operator-selectable; there is no enforced one-way hiring pipeline. Closing a vacancy or reaching its deadline prevents new applications while retaining previous applications.

## External vacancies

Adzuna search, filtering, pagination and saved snapshots remain unchanged. Adzuna details show **Apply on Employer Website**, explicitly labelled **Apply Externally via Adzuna**. The redirect is validated against supported Adzuna domains.

Track opportunity creates an account-owned external bookmark from a server-held search result or that user's saved snapshot. User-provided URLs are not accepted. My Applications shows `Tracking only — submission unverified`, with the external link and tracking date. Tracking creates no first-party application/reference, sends no CV to an external employer, and never claims a verified employer submission or status. Repeated tracking is idempotent. No external submission integration is configured.

## API

All routes require the existing JWT cookie and retain exact-origin/cross-site mutation checks and no-store response headers. The new routes have a per-account rate limit of 90 requests/minute.

| Method | Path | Access / purpose |
| --- | --- | --- |
| GET | `/api/opportunities` | Current active hosted vacancies |
| GET | `/api/opportunities/:id` | Hosted details, including closed vacancies |
| GET, POST | `/api/recruitment/vacancies` | Staff-owned list / create (admin sees all) |
| PUT | `/api/recruitment/vacancies/:id` | Staff owner/admin edits or closes |
| GET, POST | `/api/cvs` | Own CV metadata / encrypted text intake |
| GET, DELETE | `/api/cvs/:id` | Own CV text / remove reusable CV |
| POST | `/api/applications/preview` | `{vacancyId,cvId?,coverLetter?}` → private snapshot and signed review token |
| POST | `/api/applications` | Same fields plus `reviewToken` → committed receipt/reference |
| GET | `/api/applications` | Own application summaries |
| GET | `/api/applications/:id` | Applicant, owning employer or admin only |
| GET | `/api/recruitment/applications` | Staff-owned received summaries |
| PATCH | `/api/recruitment/applications/:id/status` | Staff owner/admin only; `{status}` |
| POST | `/api/applications/external` | `{jobId}` from known/saved Adzuna data; track only |
| GET | `/api/applications/external/list` | Own external opportunities |

## Verification and limitations

Implementation verification: 129 server tests and 97 client tests passed. Lint completed with the existing eight warnings and no errors. TypeScript/production build passed with the existing bundle-size warning. Both the original browser regression flow and built HTTPS production-proxy flow passed, including the new recruitment workflow. Screenshots using fictional test accounts are under ignored `Client/node_modules/.tmp/platform-ui/applications-desktop.png` and `applications-mobile.png`. No configured backend credential values were found in the built frontend artifacts.

Run server/client `npm test`, client `npm run lint`, `npm run build`, `node test/platform-browser.mjs` and `npm run test:deployment`. The platform browser test includes verified-employer creation/closure, text-file CV import, review/consent, committed-reference display, tracking, status updates, private detail rendering and mobile screenshots. It also reruns the existing coaching, roadmap, Adzuna and authentication flows. No test provisions real users, changes Atlas data or submits external applications.

New models are `Vacancy`, `ApplicantCv`, `Application` and `ExternalOpportunity`; `User` gains role and verified employer name with safe defaults. There are no seeded real employers or vacancies. The owner must configure the encryption key and provision verified accounts before this feature can be demonstrated with real persistence.

Lists show up to the latest 100 records. Large-scale pagination, employer verification intake, email notifications, downloadable original CV attachments, document key rotation, applicant withdrawal, external status confirmation and self-service deletion of submitted application records are not implemented. Confirmation means the application is stored in RiseTogether for the authorized vacancy owner; no email delivery or employer action is implied. Follow the institution/operator's retention process for submitted personal information; the existing account-deletion limitation remains.
