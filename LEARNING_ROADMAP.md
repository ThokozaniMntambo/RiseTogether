 # Learning Roadmap visualizations

Phase 2 adds an interactive current-state dashboard to Learning Roadmap and Career Analytics. No chart dependencies, database migration, provider requests or deployment are required.

## What each view means

- Overall completion: completed persisted steps divided by all steps, rounded to a whole percentage. A roadmap with no steps shows an empty state instead of a chart.
- Completed and remaining milestones: counts from the saved step checkboxes. All milestones have equal weight.
- Weekly learning progress: current completion grouped by the `Week N:` labels in persisted milestone titles. This is the planned sequence, not calendar weeks or historical activity. Select a bar with a mouse, touch or keyboard to inspect the milestone.
- Skill completion: current completion of the saved `Week N: practise SKILL` milestone linked to each saved skill. Research, projects and application preparation count toward overall completion, but do not imply completion of every skill. A completed practice milestone is not a proficiency assessment.
- Timeline: persisted milestone titles/actions in their stored order. Filter All, Remaining or Completed. Checkboxes on Learning Roadmap continue using the existing authenticated PATCH endpoint; Career Analytics provides a read-only timeline.
- Coaching activity: actual counts of currently saved career/CV/interview feedback from `/api/workspace/analytics`. Repeated saves count separately; deleting feedback reduces the count. Counts do not represent all sessions or job applications.

The dashboard updates only after a successful save response. Refresh and logout/login reload MongoDB-backed data. Replacing the roadmap retains the existing behavior: the new plan starts with all marks incomplete and the previous roadmap is replaced. The editor is available below an existing dashboard under “Edit target or replace your roadmap”.

## Data and limitations

Existing roadmaps store completion booleans, titles/actions, skills and creation time. They do not store completion timestamps, study hours, deadlines, daily activity or past versions. This phase does not create historical charts or backfill dates, and does not begin recording history. The UI labels the views “Current plan snapshot”.

Existing templates are supported without changing the schema: weekly/skill links are read from their exact saved template labels. A legacy/custom title without a week remains in the timeline without an invented week. A skill without an exact practice-milestone link shows “No linked milestone”, rather than guessing a percentage. If the server template naming convention changes, update `roadmapProgress.ts` or introduce explicit metadata with a considered migration.

Charts use native buttons and progress elements, textual values, descriptive accessible labels, visible focus, reduced-motion support and existing light/dark blue theme tokens. Completion is always stated in text as well as color. No AI readiness score or employer assessment is inferred.

## Verification

```powershell
Set-Location Server
npm test
Set-Location ../Client
npm test
npm run lint
npm run build
node test/platform-browser.mjs
npm run test:deployment
```

Unit tests cover empty, new, partial/out-of-order, completed, reversed, replaced and legacy roadmaps. HTTP tests cover authenticated persistence, idempotent toggles, complete and replacement states, logout/login and account isolation using the existing in-memory database fixtures. Browser tests exercise the actual views, keyboard week selection, filters, updates after refresh, completed/replaced plans, analytics synchronization and narrow layouts with the maximum five skills/eight weeks.

Browser screenshots are generated in ignored `Client/node_modules/.tmp/platform-ui/`: `roadmap-desktop.png`, `roadmap-mobile.png`, `roadmap-mobile-dark.png` and `analytics.png`. The production-proxy test uses the built frontend and real HTTPS cookie handling with mocked database/provider adapters. These tests do not change the real Atlas database or make paid requests. Public deployment and live Atlas verification are separate steps.
