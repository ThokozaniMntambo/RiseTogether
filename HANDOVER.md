# Platform completion handover

Implemented on 3 November 2026. No live OpenAI request, paid voice session, billing change, quota reset or spending-limit increase was made.

## Delivered

All five modules now have working screens. The existing Career, CV and Text Interview coaches remain in place. New account profiles feed an editable Career Coach prompt and roadmap target. Opt-in saved feedback connects all three coaches to account history and Career Analytics. Latest saved CV skill gaps prefill the roadmap; a weekly planning template and completion controls persist to MongoDB. Analytics displays saved-result counts and learning progress, with honest empty states.

Reliability/security changes include JWT subject validation, logout revocation of existing account sessions, replay-safe version increments, API no-cache headers, cross-site mutation rejection, account-scoped workspace queries, strict input/result schemas, workspace rate limiting, startup environment validation and bounded database operations. The forced public DNS override was removed so deployment DNS settings are respected. Existing provider error handling, reservations and limits were preserved.

The roadmap is a deterministic planning template. It does not produce AI-generated course recommendations or verify current course availability. Analytics reports retained saved feedback and self-reported progress, not a validated readiness score.

## Files created

- `Client/src/Workspace.tsx`: profile, roadmap, analytics and reusable saved-feedback components.
- `Client/src/Workspace.css`: responsive, shared-theme styling for those components.
- `Client/test/platform-browser.mjs`: full browser integration flow with actual Express routes and mocked database/provider adapters.
- `Server/models/Workspace.js` and `Server/models/SavedResult.js`: persisted account-owned data and indexes.
- `Server/routes/workspace.js`: profile, roadmap, history/deletion and analytics endpoints.
- `Server/services/roadmap.js`: bounded weekly plan template.
- `Server/services/environment.js`: startup configuration validation.
- `Server/test/workspace.test.js` and `Server/test/environment.test.js`: HTTP integration, ownership, invalid-input, revocation and configuration checks.
- `Server/testSupport/platformFixture.cjs`: test-only in-memory model adapters and mocked AI responses. Never used by production startup.
- `ARCHITECTURE.md` and this handover.

## Files modified

- `Client/src/App.tsx`: profile navigation, live module routes, available-module labels and updated dashboard calls to action.
- `Client/src/CareerCoach.tsx`: saved-profile prompt and opt-in reply history.
- `Client/src/CvCoach.tsx`: opt-in feedback history and accurate retention disclosure.
- `Client/src/InterviewCoach.tsx`: opt-in evaluation history and accurate retention disclosure.
- `Client/package.json`: `test:e2e` command.
- `Server/app.js`: workspace routes/body limit, API cache/cross-site protection and logout revocation.
- `Server/middleware/auth.js`: JWT subject and account session-version validation.
- `Server/models/User.js`: additive session version field.
- `Server/Server.js`: environment checks, bounded database/request settings and system DNS use.
- `Server/.env.example`: workspace configuration and exact-origin guidance.
- `README.md`, `Client/README.md` and `Client/INTERVIEW_COACH.md`: current features, setup, routes, persistence, cost/security constraints and verification.

## Database and API changes

New `workspaces` collection: unique account ID index, profile and one current roadmap. New `savedresults` collection: account ID/creation date index, feedback kind and validated feedback. Existing `users` gains `sessionVersion` with default zero. Older accounts need no destructive migration. Existing AI usage records and collection names are unchanged. Real MongoDB connectivity/index creation still need manual verification.

New endpoints are `GET /api/workspace`, `PUT /api/workspace/profile`, `POST /api/workspace/roadmap`, `PATCH /api/workspace/roadmap/steps/:index`, `GET/POST /api/workspace/results`, `DELETE /api/workspace/results/:id` and `GET /api/workspace/analytics`. Logout now invalidates all current sessions for that account. Existing coaching endpoint request/response contracts are unchanged. Full payloads and access rules appear in README.md.

## Automated evidence

The following were executed locally after implementation:

| Check | Result |
| --- | --- |
| Server `npm test` | 100 tests passed; database and AI mocked |
| Client `npm test` | 84 tests passed; interview/voice state, lifecycle, validation and theme checks |
| Client `npm run lint` | Exit 0; six existing React warnings remain in `auth.tsx` and `App.tsx` |
| Client `npm run build` | Passed TypeScript project checking and Vite production build |
| Client `npm run test:e2e` / equivalent direct Node command | Passed real-browser component/integration flow with actual Express routes, in-memory database adapters and mocked AI |

Browser coverage: unauthenticated redirect, registration, empty analytics, profile saving/refresh, saved-profile prompt, career chat, CV analysis, saved feedback/refresh, all five text interview answers and evaluation, CV-gap roadmap prefilling, plan creation/completion/refresh, analytics counts, mobile overflow check, logout/login persistence, API failure state, saved feedback deletion and safe rendering of hostile saved text. No Live Voice request is made. Screenshots: `Client/node_modules/.tmp/platform-ui/analytics.png`.

Backend coverage additionally checks invalid inputs, multipart upload rejection, foreign account access/deletion, database failure, copied-token revocation and old-logout replay. Existing mocked tests cover provider timeouts/refusals/credits, strict schemas and concurrent quota reservations. Mocked tests do not establish real OpenAI behavior, real MongoDB operation/indexes or production cookie transport. There is no separate new isolated React component unit suite; component behavior is exercised in the browser integration test.

## Run commands

Initial setup, from repository root:

```powershell
cd Server
npm ci
Copy-Item .env.example .env
# Edit .env locally before starting. Do not overwrite an existing configured .env.
npm run dev
```

In another terminal, from repository root:

```powershell
cd Client
npm ci
npm run dev
```

Open `http://localhost:5173`. Requirements and exact server variables are in README.md and `Server/.env.example`. For repeat runs, skip installation and environment copying. Automated tests use no `.env` and no paid AI calls.

## Lecturer demonstration

1. Start both processes, show the landing page and register a new account. Explain the five modules and privacy notices.
2. Open Your profile. Save an IT qualification, JavaScript/project skills and a junior developer goal. Refresh to demonstrate database persistence.
3. Open Career Coach and choose Use saved profile. Review the draft before sending. If live AI has been explicitly authorized and funded, send it and save useful feedback. Otherwise demonstrate previously saved feedback and run the mocked E2E suite separately, clearly identifying mocks.
4. Paste an anonymized CV of at least 100 characters. With authorized live AI, analyze and save feedback. Explain that feedback is guidance, not an ATS or employability score.
5. Select Text Mode in Interview Coach. Answer all five questions, review feedback and save it. Keep Live Voice disabled.
6. Open Learning Roadmap. Review the target and saved CV gaps, choose 1–5 skills and create a plan. Mark a step complete and refresh.
7. Open Career Analytics. Explain exactly what counts represent. Sign out and back in to demonstrate retained feedback and learning progress.
8. Show a second account with zero counts and no access to the first account's history. Delete a saved result and show its count decrease.

**Demo quota constraint:** one career reply + one CV analysis + interview generation/evaluation requires four provider requests. The unchanged hourly user limit is three. Do not silently raise it, reset usage or repeatedly retry. Split the live demonstration across UTC hour buckets, use previously saved feedback, or use the clearly identified mocked E2E demonstration. Check remaining daily/global allowance before any authorized live demo. A complete rehearsal also consumes quota.

## Manual checks before presenting

1. With your real MongoDB configuration, register, save a profile/feedback/roadmap, restart the API and confirm persistence. Verify unique email/user indexes and the saved-result account/date index exist.
2. In a normal browser on the intended origin, verify real cookie login, refresh, logout/login and two-account isolation. Check a second browser is signed out after account logout. Test missing/expired cookies, duplicate registration and invalid fields.
3. Only after explicit authorization for paid calls, verify configured models, access and current reservation adequacy, then smoke-test real CV and text-interview structured responses within remaining quotas. Do not buy credits, alter limits or clear usage for the demo. Without authorization, use saved results and disclose the mocked test evidence.
4. Check keyboard navigation, mobile layout, light/dark themes and the intended lecturer display/browser. Confirm generated feedback is factually grounded in the supplied example.
5. If deploying, verify HTTPS, Secure cookies, exact origin, SPA refresh routes, reverse proxy and API errors. Local mocks do not verify hosting.
6. Microphone/browser speech services require separate permission and privacy checks if demonstrated. Do not enable Live Voice without explicit authorization; real provider voice was not tested.

## Remaining limitations and follow-up checklist

- [ ] Verify live MongoDB operation, index creation and restart persistence.
- [ ] Complete an explicitly authorized real-provider smoke test and review configured model availability/pricing.
- [ ] Verify production deployment and real cookie transport, if presenting a hosted build.
- Six pre-existing React lint warnings remain (Fast Refresh exports, auth effect state updates and render-time year calculation). No lint errors remain.
- Raw PDF/DOCX upload is unsupported. CVs must be pasted as text.
- Draft chats and unfinished interview answers clear on refresh/navigation. Only explicitly saved feedback persists; it does not retain raw CVs or interview answers.
- History displays the latest 30 saved results across modules. There is no paginated older-history UI or automatic retention limit. Repeated saves count separately, and saves are not cryptographically attested AI records.
- Roadmap resources are generic learning actions, not a curated course catalog, adaptive AI curriculum or verified external links. Each account has one replaceable plan.
- Analytics uses saved-result counts and self-reported step completion; no validated skill, readiness or labor-market statistics are provided.
- Password reset, email verification, self-service account/profile deletion and global multi-instance in-flight locks remain future work. Existing persistent global AI budget caps still apply across instances.
- Live Voice remains restricted and unverified against a live provider. No credentials or infrastructure were changed to enable it.

There are no known failing automated checks in the final run. The manual checks above are still required; passing mocks is not evidence of a flawless deployed application.
