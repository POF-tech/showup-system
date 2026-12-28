# Show Up API

Node/Express backend for the React application. MongoDB is the source of truth for users and calendars.

## Local setup

1. Copy `.env.example` to `.env` and set `JWT_SECRET` and `MONGO_URI`.
2. Install dependencies with `npm install`.
3. Start the API with `npm run dev` (or `npm start`). Development uses `nodemon` and restarts after source changes.

The API listens on `http://localhost:4000` by default. Sensitive values stay in the server environment: JWT secret, MongoDB credentials, Anthropic key, and ConvertKit credentials. `GET /health` verifies database connectivity without exposing configuration.

## API surface

- `POST /api/auth/signup`
- `POST /api/auth/login`
- `GET /api/auth/me`
- `POST /api/generate`
- `POST /api/calendar/save`
- `GET /api/calendars`
- `GET /api/calendar/:id`

`POST /api/generate` requires a bearer token and calls Anthropic. It preserves the legacy free-plan usage guard at 25 requests. Calendar documents are stored under the authenticated MongoDB user id.

The Anthropic model is controlled by `ANTHROPIC_MODEL`; the example defaults to `claude-sonnet-4-6`. Use a model enabled for your Anthropic account. `AI_TIMEOUT_MS` defaults to 90000 and can be lowered or raised up to 120000. Set `LOG_LEVEL=debug` during development or `LOG_LEVEL=info` in production. Development logs are human-readable; production logs are JSON for log aggregation. Logs include request IDs, route, status, duration, database connection lifecycle, and AI lifecycle. Passwords, tokens, request bodies, connection strings, and API keys are deliberately excluded.

## Growth Academy access foundation

Phase 3 adds hashed, expiring invitations and server-side `GROWTH_ACADEMY` entitlements. Configure `INVITATION_EXPIRY_DAYS`, `PUBLIC_APP_URL`, and `ADMIN_API_KEY`. Set `RESEND_API_KEY` and `EMAIL_FROM` to send transactional invitation email; ConvertKit signup synchronization remains supported. Admin invitation routes require the `X-Admin-Key` header and are backend-only until Phase 4.

- `POST /api/admin/invitations`
- `GET /api/admin/invitations`
- `POST /api/admin/invitations/:id/resend`
- `POST /api/admin/invitations/:id/revoke`
- `GET /api/invitations/validate?token=...`
- `POST /api/auth/invitation-register`
- `POST /api/auth/claim-invitation`

Set `ADMIN_EMAILS` to a comma-separated list of administrator emails. On successful login, those configured accounts receive the server-side `ADMIN` role. Admin dashboard requests then require the normal bearer token plus that database role.

For invitation delivery, `EMAIL_FROM` must use an address or domain verified in Resend. A provider rejection does not delete the invitation; the dashboard reports the delivery failure and the invitation can be resent after the configuration is corrected.

## Welcome email, password reset and calendar allowance

Transactional email (welcome and password reset) is sent through Resend using the same `RESEND_API_KEY` and `EMAIL_FROM` as invitations. Credentials never leave the server. If they are not set, registration and reset requests still succeed and the skipped send is logged.

- A welcome email is sent once per account after a successful `POST /api/auth/signup` or a new-account `POST /api/auth/invitation-register`. The user record is claimed first (`welcomeEmailStatus`: `SENT`, `FAILED` or `NOT_CONFIGURED`) and the request carries an idempotency key, so retries cannot send a duplicate. A delivery failure never fails the registration. A failed send is retried once after `WELCOME_EMAIL_RETRY_DELAY_MS` (default 5000) and again on the user's next log in, up to 5 attempts and only within 14 days of signup. Accounts created before this feature are never sent a late welcome.
- `POST /api/auth/forgot-password` `{ email }` always returns the same message whether or not the account exists. Tokens are random, stored only as SHA-256 hashes in `password_resets`, single-use, and expire after `PASSWORD_RESET_EXPIRY_MINUTES` (default 60). Requesting a new link invalidates the previous one. Limits: 3 emails per account per hour, and 20 requests per client address per 15 minutes. Address limits are stored in the `rate_limits` collection (hashed address, removed automatically on expiry), so they hold across instances and restarts. When the API runs behind a reverse proxy or load balancer, set `TRUST_PROXY` (for example `1` for a single proxy) so each visitor is counted by their own address rather than the proxy's.
- `GET /api/auth/reset-password/validate?token=...` and `POST /api/auth/reset-password` `{ token, password }` (8-200 characters). The link in the email points to `PUBLIC_APP_URL/reset-password?token=...`, so the frontend host must serve the app for that path, as it already does for `/register` and `/admin`. A successful reset increments the account's `sessionVersion`, which is embedded in every login token and checked on each authenticated request, so all earlier sessions end immediately (`401` with `code: "SESSION_ENDED"`). Tokens still expire after 7 days.
- `GET /api/calendars/allowance` returns `{ allowance: { unlimited, limit, used, canCreate }, growthAcademyUrl }`. Free accounts may generate one calendar; `premium` plans and active Growth Academy entitlements are unlimited. `POST /api/generate` with `stage: "calendar"` reserves the free slot atomically before generating, releases it if generation fails, and answers `403` with `code: "CALENDAR_LIMIT_REACHED"` when the allowance is used.
- The Growth Academy URL used by the upgrade prompt is managed on the admin page (`GET`/`PUT /api/admin/settings`, admin only) and stored in the `settings` collection. It must be an `http://` or `https://` URL; saving an empty value clears it and the prompt is shown without a link. The saved value is the source of truth. `GROWTH_ACADEMY_URL` in the environment is only a starting value used until an admin saves the setting for the first time.
- `POST /api/calendar/save` follows the same allowance: a free account can hold one saved calendar (`403`, `code: "SAVED_CALENDAR_LIMIT_REACHED"` afterwards), while premium plans and Growth Academy members are bounded only by a safety cap of 200. A calendar may have up to 200 posts and a name of up to 150 characters. Existing saved calendars are never removed by these limits.
- Invitation email: the Kit list sync is best-effort, so a Kit outage no longer blocks the invitation. Calls to Kit and Resend time out after 15 seconds, and a Resend rejection includes Resend's own explanation in the message shown to the admin.

## Dashboard, research engine and Lead Magnet Gradeometer

The app opens on a dashboard (`/`) with two tools: the content calendar (`/calendar`) and the Lead Magnet Gradeometer (`/gradeometer`). They are independent: a member can use either, in any order. The frontend host must serve the app for these paths, as it does for `/register` and `/admin`.

**Prompts are built on the server.** `POST /api/generate` no longer accepts prompt text. It takes `{ stage, form, ... }`, checks the answers (`src/services/prompts.js`) and builds every prompt itself, so the Anthropic key can only be used for ShowUpp's own steps. Pages loaded before this change get `400` with `code: "APP_UPDATED"` and a message asking the member to refresh, so deploy the API and the frontend together.

- `stage: "questions"` `{ form }` runs audience research, writes questions from the findings and saves the research (`research` collection). Returns `{ questions: [{ question, source, url }], researchId, sources, trend }`. Questions written without a finding behind them are labelled `ShowUpp suggestion`.
- `stage: "pillars"` `{ form, questions: [string] }`.
- `stage: "calendar"` `{ form, slots, pillars, leadMagnetId? }`. With `leadMagnetId` (one of the member's own grades), about one post in four also promotes that lead magnet; the response lists them in `promotedDays`.

**Research engine** (`src/services/research`). Sources run in parallel and each is reported as `ok`, `not_connected` (no key) or `unavailable` (failed this time); one failing source never stops the others. Members only see the sources that found something; admins see every source's setup and latest result at `GET /api/admin/settings/research`. A grade is refused, without using a free grade, when no source finds anything. Results are cached per source and search phrase in `research_cache` for `RESEARCH_CACHE_DAYS`.

| Source | Shown as | Needs |
| --- | --- | --- |
| SerpApi | Google Autocomplete, Google People also ask, Google Trends, Reddit | `SERPAPI_API_KEY` |
| YouTube Data API | YouTube | `YOUTUBE_API_KEY` |
| Claude web search | Forums and social media, Existing lead magnets | `ANTHROPIC_API_KEY` (web search is on unless switched off in the Claude Console) |

Reddit closed new Data API access on 31 October 2026 and blocks Anthropic's web search, so Reddit threads come from a Google search of reddit.com through SerpApi.

**Gradeometer** (`src/routes/leadMagnets.js`, `src/services/gradeometer`).

- `GET /api/lead-magnets/allowance` returns `{ allowance: { unlimited, limit, used, canGrade }, growthAcademyUrl }`. Free members get `FREE_GRADE_LIMIT` grades (re-grades count); grading never uses up the free calendar.
- `GET /api/lead-magnets/framework` returns the criteria, weights, level definitions and formats.
- `GET /api/lead-magnets` (summaries, newest first) and `GET /api/lead-magnets/:id` (one grade with its research).
- `POST /api/lead-magnets/grade` `{ business, leadMagnet: { title, format, problem, promise, leadsTo }, previousId? }` runs audience and competitor research, asks Claude to place the idea on a level from 0 to 4 for each criterion with cited research ids, then calculates the score itself (weight x level / 4, summed). Unknown citations are dropped. The grade is saved with its research in `lead_magnets`. With `previousId` it is a re-grade: it joins that grade's series and stores the previous score. Free slots are reserved before the slow work and released if it fails; `403` with `code: "GRADE_LIMIT_REACHED"` when they are used up.
- Each grade also returns `concept`: the one recommended lead magnet (`title`, `format`, `key benefit` as `benefit`, `contents`, `why`), pulled together from the research. Older grades have none; the results page builds one from their alternatives. `leadMagnet.contents` (optional) lets a concept's contents count towards its grade.
- A re-grade stores `previous` (`title`, `format`, `score` and each criterion's `level` and `points`), so the results page can show what changed criterion by criterion.
- `PUT /api/profile` `{ leadMagnetId }` saves a member's chosen lead magnet (one of their own grades; `null` clears it). The calendar ticks and selects it by default, using the newest grade in its series.

The framework lives in `src/services/gradeometer/framework.js`. Its weights and level wording are a **draft** to replace with the client's own definitions. Weights must add up to 100, which is checked at start-up. Raise `FRAMEWORK_VERSION` when they change, so saved grades show which version scored them.

`npm run grade-consistency` grades 20 sample lead magnets 3 times each against the same research and reports the spread of scores. It calls the real research sources and the Anthropic API, so it costs money; `npm run grade-consistency -- 3` runs only the first 3.
