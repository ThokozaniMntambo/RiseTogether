# RiseTogether client

React/TypeScript, Vite, React Router and the shared light/dark theme. The workspace includes account profiles, Career Coach, CV Coach, Text Interview Coach, a template-based Learning Roadmap, saved feedback and Career Analytics.

```powershell
npm ci
npm run dev
```

Start the Express API separately from `../Server` with `npm run dev`. Open http://localhost:5173; Vite proxies `/api` to port 5000. See the [root setup guide](../README.md) for server configuration. Never put API keys in client variables.

```powershell
npm test
npm run lint
npm run build
npm run test:e2e
```

The build includes TypeScript checks. Frontend tests cover interview/voice state and themes. E2E starts Vite on port 5182, an ephemeral Express fixture and an installed Chromium browser; it exercises real components and routes with mocked database/AI operations. It does not load `.env` or verify real providers. Set `CHROME_PATH` when needed. Browser execution can require sandbox permission.

Saved feedback persists only after the user selects Save feedback. Raw CVs, chat drafts, questions and interview answers remain transient. Profiles and roadmap completion are stored on the server. Live Voice stays disabled unless separately authorized and configured.

See [architecture](../ARCHITECTURE.md) and [handover, demonstration and manual checks](../HANDOVER.md). Build output is `dist`; production requires SPA fallback and an HTTPS `/api` reverse proxy.
