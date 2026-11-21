# Architecture

## Runtime and trust boundaries

React/TypeScript → credentialed Axios `/api` → Express → MongoDB. AI generation routes additionally call OpenAI only after authentication, validation and a successful atomic usage reservation. Page loads, profile editing, saving feedback, roadmap creation and analytics never call OpenAI.

Development uses the Vite proxy on localhost:5173 to the API on port 5000. Production needs same-origin HTTPS hosting, a reverse proxy and SPA fallback. Cookies are HTTP-only, SameSite=Lax and Secure in production. Cross-site cookies are not supported by this deployment design.

Authentication loads the user for each request, validates the JWT algorithm and ObjectId subject, and compares the token version with the account session version. Logout conditionally increments that version so existing account sessions stop working. There is no refresh-token or password-reset system.

## Collections and indexes

| Collection | Data and indexes |
| --- | --- |
| `users` | Existing unique email index; new numeric `sessionVersion`, default 0. Password hash excluded from normal selection and public responses. |
| `workspaces` | New unique `user` index. One profile and one current roadmap per account. Roadmap stores target, skills, creation date and completion flags. |
| `savedresults` | New `{user:1,createdAt:-1}` index. Opt-in career replies, CV feedback or interview evaluation, with kind and timestamps. No raw CV or interview answer fields. |
| `careersessions` | Existing `{user:1,createdAt:-1}` index and legacy career profile reports; unchanged. |
| `aiusages` | Existing request counters, reservation totals, fixed time buckets and lifetime global record; unchanged. Never reset to resolve quota exhaustion. |
| `realtimeleases` | Existing restricted Live Voice concurrency/cost safeguards; unchanged and disabled by default. |

Changes are additive. Mongoose registers the new collections/indexes on connection/use; no destructive migration or historical rewrite is needed. Existing user documents without a session version behave as version zero, and logout handles that case. Before a production rollout, verify indexes exist using the deployment's index-management process. No real Atlas index creation was verified during automated tests.

## Ownership and validation

All workspace filters use `req.user.id`, never a submitted user ID. Updating learning steps includes the account filter and an existence condition. Deletion includes both account and result ID and returns the same 404 for missing and foreign records. Analytics aggregates only the authenticated user's results. History is limited to the latest 30 results across all kinds; analytics counts all retained results.

Profile fields allow at most 1,000 characters; education and goals require two characters. Roadmaps accept a target up to 120 characters and 1–5 skills of 2–80 characters each. Result saves use the existing strict CV/interview output validators and a bounded career reply shape. Saved results are user-submitted copies, not cryptographically attested provider output; analytics deliberately reports counts rather than verified performance scores. Unknown fields and object-shaped string inputs are rejected.

The saved-result route accepts up to 96kb JSON; normal workspace requests retain the 16kb limit. All workspace operations have a per-account 120/minute limiter. File processing and multipart uploads are unsupported. MongoDB query/socket/selection timeouts bound database failures; provider calls retain their separate 45-second timeout and no-retry configuration.

## Integrated product flow

1. Save education, skills, interests and career goals in Your profile.
2. Career Coach's Use saved profile button creates an editable local prompt. The user reviews and sends it; there is no automatic provider request.
3. Complete CV analysis and save feedback explicitly. Stored feedback can include excerpts; the original CV is not stored.
4. Complete Text Interview and save its evaluation explicitly. Questions, drafts and submitted answers remain transient.
5. Roadmap loads the saved target and latest saved CV skill gaps if available. The user reviews or edits them before creating a template. Explicitly replacing a roadmap replaces completion flags.
6. Analytics derives counts and learning completion from persisted account records. No datasets means zero counts and a useful empty state.

Feedback is rendered as escaped React text, not raw HTML or Markdown. No AI-provided URLs are automatically executed. Errors preserve existing drafts where the original coaching flows support that behavior. Saved feedback remains available when a later provider request fails.

## Reliability and limits

Atomic MongoDB reservations remain authoritative across application instances. Generation locks in individual coaching routes are process-local; they do not guarantee one in-flight generation across multiple server instances. Global spending/request caps still constrain all instances. Budget reservations are estimates rather than measured OpenAI charges.

Saving feedback is a separate, explicit operation. If a save succeeds but its response or subsequent history refresh fails, check history before saving again; duplicate saves are possible. Account-wide result storage has no retention TTL or lifetime item cap yet. Profile/account deletion, raw document upload, unfinished interview recovery and chat transcript persistence are outside the completed scope.

## Tests

Server tests mock Mongoose model methods and AI SDK responses. Platform browser tests drive React against actual Express routes through a CDP network bridge, retaining an in-memory test database and session cookie across page refreshes. This tests application contracts and UI behavior without a live MongoDB server, real browser cookie transport, provider billing or microphone access. Those require the manual checks in HANDOVER.md.
