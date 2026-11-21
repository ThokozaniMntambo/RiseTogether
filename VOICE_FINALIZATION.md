# Phase 4 — Voice interview finalization

Status: code and mocked verification only. No paid Realtime session, public deployment, provider setting change, credential rotation or historical usage reset was performed. Read-only model visibility and budget diagnostics were run. This document supersedes historical readiness snapshots in `REALTIME_INTERVIEW.md`.

## Where the one-minute cap was enforced

Before this phase:

1. Local `Server/.env` had `REALTIME_MAX_SECONDS=60`. `Server/services/realtimeConfig.js` read that value and allowed 60–600 seconds. The environment file has not been edited.
2. The same file's `config(userId)` also returned `Math.min(60, maxSeconds)` for an authenticated local development test account. That clamp has been removed.
3. `Server/services/realtimeInterview.js` used the resulting duration for its MongoDB lease expiry, session deadline and backend timer. The client in `Client/src/realtimeInterview.ts` mirrored the server's `expiresAt` value; it did not contain a separate unconditional one-minute expiry.
4. The one-minute warning (`expiresAt - 60000`) is a warning before the deadline, not a 60-second session limit. It remains.

The configuration now requires an approved server ceiling of **300 or 600 seconds**. A request can select 300 (5 minutes) or 600 (10 minutes), but never exceed that ceiling. Invalid or obsolete 60-second configuration fails closed rather than silently increasing a paid duration. No existing spending ceiling or live duration setting was increased by this work.

## Features preserved and improved

- Existing browser WebRTC audio, server-side OpenAI WebSocket sideband, semantic voice activity detection, interruptions, patient pacing and follow-up questions remain.
- Alex's instructions now reflect the actual selected maximum duration. Approximately five main topics remain a guide, with follow-ups based on the candidate's actual answers.
- The UI shows connection state, microphone capture/mute/release state, elapsed time, remaining time, one-minute warning, End Interview, transcript warnings and provider/network recovery messages.
- Short disconnections get up to 10 seconds to recover the existing connection. No replacement paid session is started automatically.
- Elapsed/remaining values use server-issued timing, adjusted for the browser clock offset; displayed clocks stop after local termination. Server time, usage and heartbeat controls remain authoritative.
- Captions preserve conversation item order when candidate transcription arrives after a follow-up. Final feedback continues using the available server transcript, with null scores or an insufficient-evidence message where appropriate. Missing answers are never invented.
- End Interview releases browser media immediately. If the server cannot confirm provider hangup, a visible cleanup-pending message is returned and the durable lease is retained for the reaper. Do not interpret microphone release as proof of provider hangup.
- Text Interview Coach remains available. Selecting Voice Mode only performs authenticated read-only readiness checks; it does not request a microphone or create a provider session. Starting is blocked when configuration/shared capacity checks fail.

## Strict budget enforcement

The previous text-development quota exception still applies to its existing text coaches. **Audio reservation bundles and voice feedback retries always enforce normal persistent quotas**, including local approved development accounts. No historical record is deleted, refunded or reset. Voice creation also enforces the configured shared budget ceiling without a development exemption.

Both 5- and 10-minute options retain the full existing reviewed reservation: at least $2.75 for voice plus $0.10 for feedback, reserving two request slots up front. Five minutes is not advertised as half price, and no reservation floor was lowered. The existing response ceiling (24), output/context bounds, estimated usage cutoff, heartbeat watchdog and orphan reaper remain. Usage safeguards or natural interview completion may end a call before its selected maximum.

Reservation arithmetic is application planning, not an OpenAI credit balance or guaranteed invoice ceiling. Official model documentation currently lists the existing mini model at $10/$20 per million input/output audio tokens and $0.60/$2.40 for text. The existing separate transcription planning allowance was not established by the fetched current model page; the operator must verify transcription pricing and the combined reservation before activation. The code's dated cost assumptions have not been presented as newly verified pricing or changed automatically.

The `REALTIME_PROJECT_HARD_CAP_CONFIRMED` flag is an operator assertion. The application cannot verify it. A project budget notification is insufficient evidence of a provider-enforced hard spending limit. If a suitable enforced provider control cannot be verified, keep voice disabled.

## Readiness levels and current blockers

| Level | Meaning | Current result |
| --- | --- | --- |
| Configuration ready | Required local gates plus shared budget capacity pass; no paid call | Actual local settings fail: the obsolete 60-second ceiling must be reviewed, and the shared pool has no remaining capacity |
| Mocked success | Tests with fake media, provider and database adapters | Covered by automated tests; does not prove audio transport/provider access |
| Verified live voice | Approved real microphone/audio, provider sideband, timing, transcript and feedback test | **Not performed** |

Read-only checks in this phase found:

- The dedicated Realtime key is present, but both `gpt-realtime-2.1-mini` and `gpt-transcribe` model visibility requests returned HTTP 401 with `expired_secret_key`.
- A value-free shape check identified a project-API-key-shaped credential, rather than an obvious ephemeral client secret. Shape is not authentication; the provider's 401 remains authoritative.
- Atlas reported a $4.25 cumulative application ceiling, $35.95 already reserved, $0 remaining reservation capacity, 68 reserved request slots and 132 remaining global slots. Per-user hourly/daily availability was not checked by the CLI. These numbers are a dated snapshot, not provider billing telemetry.
- The default local resolver refused the Atlas SRV lookup. Rerunning the read-only command with the documented DNS override for that process only obtained the snapshot. No `.env` or hosting resolver setting was changed. Render should still use its system resolver unless hosting diagnostics establish a problem.
- Provider credits, actual provider-enforced spending controls and standard-key feedback access remain unverified. Successful model metadata visibility alone would not prove any of these or successful audio negotiation.

The authenticated `GET /api/ai/interview-coach/realtime/configuration` endpoint reads local gates and the global reservation snapshot without reserving quota. It never validates provider credentials or starts audio. Per-account hourly/daily limits are enforced atomically at actual creation. The UI labels a passing result “Configuration ready — live voice not yet verified”.

## Exact operator activation steps

1. Keep deployment and paid-session testing paused until explicitly approved. If configuring a rollout, keep `REALTIME_ENABLED=false` while preparing the following settings.
2. In the intended OpenAI project, replace/revoke the expired dedicated key through the private provider console. Install its replacement only as backend `OPENAI_REALTIME_API_KEY`. Verify permissions for the existing realtime/transcription models. Verify backend `OPENAI_API_KEY` and access to the reviewed `OPENAI_INTERVIEW_MODEL=gpt-4.1-mini` for feedback. Never put keys in frontend/Vercel `VITE_*` variables or chat.
3. Verify provider credit availability, billing/rate limits and a genuinely enforced provider spending control. Review current realtime/transcription/feedback pricing and the reservation assumptions. Set `REALTIME_PROJECT_HARD_CAP_CONFIRMED=true` only after that verification; otherwise leave voice disabled.
4. Review the existing cumulative reservations and obtain approval for any application budget change. At the recorded snapshot, one minimum $2.85 voice/feedback bundle would require an application ceiling of at least $38.80 before any other attempts. That arithmetic creates no provider credits and is not a recommendation to approve spending automatically. Do not delete/refund usage to obtain capacity. Confirm two user/global request slots are available and account hourly/daily limits permit them; retain any stricter approved policy.
5. Set `REALTIME_SESSION_RESERVE_USD` to the reviewed approved amount (minimum $2.75) and `REALTIME_MAX_SECONDS=300` for a 5-minute-only rollout, or `600` to allow both 5 and 10 minutes. Keep `REALTIME_ALLOWED_USER_IDS` restricted to verified presentation accounts. Prefer `AI_DEV_TEST_MODE=false` for the presentation; voice does not use that quota exception in any case.
6. Restart the backend and run the read-only commands from `Server`:

   ```powershell
   npm run realtime:diagnose
   npm run realtime:diagnose -- --check-budget --check-provider
   ```

   The second command reads the budget and model metadata only. If a local SRV problem is confirmed, use the optional `DNS_SERVERS` workaround described in `DEPLOYMENT.md` for that local process. Do not apply the workaround blindly on Render. Inspect failures by safe codes, not raw keys/error bodies. Model-check failures now produce a nonzero exit status.

7. Once gates, budgets, credentials and operator approval are resolved, set `REALTIME_ENABLED=true` for the restricted rollout and restart. In the signed-in allowed account, select Voice Mode and recheck readiness. A passing configuration check still does not certify live voice.
8. **Only after separate paid-session approval**, run one controlled real 5-minute interview. Confirm microphone permission, greeting/waiting, follow-ups, interruptions, mute/speaker controls, a session beyond 60 seconds, manual end, provider hangup, transcript order and final feedback. Inspect provider usage privately. A later approved test can verify the full 5/10-minute expiry. Do not repeatedly retry failed paid sessions.
9. Record the actual browser, environment, session outcome and safe diagnostic codes before calling live voice verified. Keep Text Mode as the presentation fallback. If provider cleanup is pending, resolve the retained lease/provider call before starting another interview.

## Vercel and Render compatibility

The frontend continues to use same-origin `/api` through Vercel's external HTTPS rewrite, preserving the existing HTTP-only JWT cookie and mutation protections. Setup, readiness, heartbeat, end and feedback are ordinary HTTPS requests. Browser audio goes directly to OpenAI through WebRTC; Render makes the outbound WSS sideband connection. A WebSocket tunnel through Vercel is not needed.

Use HTTPS for microphone access, one Render instance for in-memory live session state, and the existing MongoDB lease collection for orphan cleanup. Deployments/restarts interrupt interviews and lose in-memory transcripts. Avoid deployment during the demonstration. Render free-service cold starts and restrictive campus WebRTC networks still require real-environment testing. No paid service setting was changed to address them. See `DEPLOYMENT.md` for cookie, proxy and Atlas setup.

## Automated verification

Server tests cover both 300/600-second sessions beyond 60 seconds, expiry, normal quotas in development mode, manual stop/idempotency, heartbeat loss, provider failure, transcript ordering, feedback, usage cutoffs and retained-lease cleanup. Client tests cover timing, recovery without new session creation, microphone release, late responses, transcription and cleanup messages.

`node test/interview-browser.mjs --start-vite` runs an isolated local Vite server and fully mocked API/media browser flow. It covers text completion/quota errors, voice controls, simulated elapsed time above one minute, completion feedback, unsupported browsers and credential failure. Screenshots are generated under ignored `Client/node_modules/.tmp/interview-ui/`, including `voice-active-mobile.png`. These screenshots are mocked UI evidence only.

The full platform browser regression and `npm run test:deployment` also verify that unavailable voice does not prevent the text interview, authentication, applications, Adzuna or roadmap flows. Neither test starts paid audio or writes to the real database.

Final automated results: 133 server tests and 103 client tests passed. Lint completed with eight existing warnings and no errors. The production build passed with the existing large-bundle warning. Mocked voice UI, full platform browser regression and built HTTPS proxy tests passed. Live microphone/provider functionality remains unverified.

## Official references

- [Realtime session lifecycle and 60-minute provider maximum](https://developers.openai.com/api/docs/guides/realtime-conversations)
- [Existing GPT-Realtime-2.1 mini model and pricing](https://developers.openai.com/api/docs/models/gpt-realtime-2.1-mini)
- [Official pricing](https://developers.openai.com/api/docs/pricing)
- [Existing GPT-Transcribe model](https://developers.openai.com/api/docs/models/gpt-transcribe)
- [Render outbound WebSocket support](https://render.com/docs/websocket)
- [Vercel external rewrites](https://vercel.com/docs/routing/rewrites)
