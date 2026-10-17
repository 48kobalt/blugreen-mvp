# BluGreen MVP website

The student and instructor portals: a React single-page app (Vite, TypeScript, React Router) that signs in with the Microsoft Entra External ID tenant through MSAL and calls the API at `/api` on the same site. No UI library; the styles in `src/styles.css` follow the BluGreen brand colors (Blu for instructor screens, Green for student screens and anything clickable).

## What's in it

| Area | Pages |
| --- | --- |
| Signed out | Sign in, or create an account (the tenant's `signup-signin` user flow; "Forgot password?" is on its sign-in page) |
| Student portal (`/student`) | Home, lessons (request from your instructor's catalogue, cancel), golf notes (yours and your instructor's; add, edit and delete your own), your instructor (search, ask to join, leave), messages, profile (account, golf profile, apply to be an instructor) |
| Instructor portal (`/instructor`) | Asks for the account's 6-digit instructor key once per browser session. Home (new student and lesson requests, upcoming lessons), students (accept, decline, notes, book a lesson), lessons (schedule, reschedule, complete, cancel, decline, book), lesson catalogue, messages, instructor profile, lock the portal |
| Admin (`/admin`, admins only) | Instructor applications (approve emails the key, decline with a note), people and keys (issue, reset, revoke, unlock), the Site Admin inbox, sending a message as Site Admin, and **Load / Reset sample data** (Dev) |

Switching from student to instructor needs the key; going back to student needs nothing and keeps the instructor session, so the key isn't asked again until the browser session ends or the person chooses **Lock instructor portal**. An account that isn't an instructor sees the application form instead of the key prompt.

Messages and the unread count refresh every 15 to 60 seconds while the page is open (no SignalR yet).

## Settings

Sign-in settings are build-time values in `.env.<mode>`. None of them are secret.

| File | Used by |
| --- | --- |
| `.env.dev` | `web-deploy` for Dev, `npm run build` |
| `.env.development` | `npm run dev` on your machine (signs in to the Dev tenant; `http://localhost:5173` is a registered redirect URI) |

Prod gets a `.env.prod` with the Prod tenant's values when that tenant exists, and `web-deploy` gains a `prod` option.

| Variable | Value |
| --- | --- |
| `VITE_AUTH_CLIENT_ID` | The SPA app registration (`blugreen-spa-dev`) |
| `VITE_AUTH_AUTHORITY` | `https://<subdomain>.ciamlogin.com/<tenant id>` |
| `VITE_API_SCOPE` | `api://<API client id>/access_as_user` |
| `VITE_ENV_LABEL` | Shown as a badge next to the logo (`Dev`); leave empty in Prod |

The SPA app registration needs the site's address as a **Single-page application** redirect URI (Dev has `https://kind-beach-0fbbd9210.3.azurestaticapps.net` and `http://localhost:5173`).

`public/staticwebapp.config.json` sends every page address to `index.html` (so links like `/student/notes` work on refresh) and leaves `/api/*` to the API.

## Working locally

```bash
cd web
npm install
npm test
npm run dev        # http://localhost:5173; /api goes to http://localhost:7071 (func start in api/)
```

To work without signing in, run the API locally with `AUTH_DEV_BYPASS=true` (see [`../api/README.md`](../api/README.md)) and create `web/.env.local` with `VITE_DEV_USER=<any id>|<email>|<name>`, for example `local-admin|you@example.com|Your Name` to match the example `ADMIN_EXTERNAL_IDS`. The app then sends `X-Dev-User` instead of a token. To switch people in the browser, set `localStorage['bg.devUser']` to another `<id>|<email>|<name>` and reload. This works only in `npm run dev`; built sites always sign in.

## Deploying

**Actions > web-deploy > Run workflow**, environment `dev`. It type-checks, tests and builds the site with `.env.dev`, then uploads `web/dist` to `swa-blugreen-mvp-dev`. `web-ci` runs the same checks on every pull request that touches `web/`.

## Not built yet

Lesson recording and transcription, the AI golf assistant, notifications and calendar sync, round journaling, and live (SignalR) messages. The API doesn't have them yet either.
