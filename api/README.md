# BluGreen MVP API

Azure Functions (Flex Consumption, Node.js 22, TypeScript, programming model v4) over the environment's PostgreSQL database. Every route is under `/api`; the Static Web App forwards `/api/*` here.

## How it fits together

- **Sign-in** is the Microsoft Entra External ID tenant. The web app sends the user's access token as `Authorization: Bearer …`; the API checks its signature, issuer, audience and the `access_as_user` scope, then identifies the person by the token's `oid`. Nothing about roles comes from the token.
- **Accounts** are created on the first call (sign-up stays open). Every account is a student. Admins are the External ID object IDs in `ADMIN_EXTERNAL_IDS`.
- **Becoming an instructor:** the account applies (`POST me/instructor-application`), and the admin inbox gets an email with a link to the admin screen. When the admin approves, the account becomes an instructor and its instructor key is emailed to the account's own address. The admin never sees the key unless that email fails, in which case the approve response carries it. Emails go through Azure Communication Services, are plain text, and never fail the request that sent them.
- **Database** sign-in uses the API's managed identity (`id-api-blugreen-mvp-<env>`), which is a PostgreSQL Entra administrator; there is no password. The schema lives in `db/migrations/*.sql` and is applied automatically the first time the API touches the database (set `DB_AUTO_MIGRATE=false` to stop that). `api-deploy` calls `/api/health` after deploying, which applies new migrations straight away.

### Switching portals

- **Student to instructor:** `POST /api/portal/instructor` with `{ "key": "123456" }`. The key is the account's own secret 6-digit instructor key, stored only as a scrypt hash. A match returns `portalSession`, which the web app keeps for the browser session (sessionStorage) and sends as `X-Portal-Session` on every `/api/instructor/*` call. It lasts 12 hours.
- Five wrong keys in a row lock the key for 15 minutes (`423`); the admin can unlock it. Parallel guesses are serialized, so the limit holds.
- **Instructor to student:** `DELETE /api/portal/instructor`. Student routes never need the key.
- Issuing or resetting a key ends the account's open instructor sessions; revoking it also removes the instructor role.

## Endpoints

| Who | Route | What |
| --- | --- | --- |
| Anyone | `GET health` | Database check (and migrations) |
| Signed in | `GET, PATCH me` | The account, its roles and key status; set display name, birthday (18+), phone |
| | `GET, PUT me/student-profile` | Handicap, hand, home course, goals, bio |
| | `POST, DELETE portal/instructor` | Open the instructor portal with the key / go back to student |
| | `GET instructors?q=`, `GET instructors/{id}` | Find instructors by name or place; profile and lesson catalogue |
| | `GET, POST, DELETE me/instructor-application` | Apply to be an instructor (`{ message }`), see your latest application, withdraw it |
| | `GET, PUT, DELETE me/instructor` | Your instructor (one at a time); `PUT { instructorId }` asks to join |
| | `GET, POST me/lessons`, `GET, PATCH me/lessons/{id}` | Your lessons; request one from your instructor's catalogue; cancel |
| | `GET, POST me/notes`, `PATCH, DELETE me/notes/{id}` | Your golf notes (yours and your instructor's); `?lessonId=` filters |
| | `GET me/contacts` | Who you can message: your instructor, your students, Site Admin |
| | `GET me/conversations` | Your conversations, latest message and unread count |
| | `GET, POST me/messages`, `POST me/messages/read` | `?with=<user id>` or `site-admin`; send `{ to, body }`; mark `{ with }` read |
| Instructor (key) | `GET, PUT instructor/profile` | Bio, location, specialties, certifications |
| | `GET, POST instructor/lesson-types`, `PATCH, DELETE …/{id}` | Lesson catalogue (`DELETE` retires a lesson type) |
| | `GET instructor/students`, `GET, PATCH, DELETE instructor/students/{studentId}` | Students and requests; `PATCH { "status": "active" }` accepts |
| | `GET, POST instructor/students/{studentId}/notes` | That student's notes |
| | `GET, POST instructor/lessons`, `GET, PATCH instructor/lessons/{id}` | Lessons; book one directly; schedule, decline, complete, cancel |
| Admin | `GET manage/users?q=` | Accounts, roles and key status |
| | `GET manage/instructor-applications?status=` | Applications; `pending` by default, or `approved`, `rejected`, `withdrawn`, `all` |
| | `POST manage/instructor-applications/{id}/approve`, `…/reject` | Approve (emails the key) or decline (`{ note }`, emailed to the applicant) |
| | `POST, DELETE manage/users/{id}/instructor-key` | Issue or reset (emails the key; returned only if that fails) / revoke |
| | `POST manage/users/{id}/instructor-key/unlock` | Clear a lockout |
| | `GET manage/conversations`, `GET manage/messages?with=`, `POST manage/messages/read` | The Site Admin inbox |
| | `POST manage/messages` | `{ to: [ids], body }`: send as **Site Admin** (recipients never see which admin) |
| | `POST manage/seed` | Dev only: load sample data; `{ "reset": true }` reloads it |

Admin routes are under `manage/` because Azure Functions reserves routes that start with `admin`. Errors are `{ "error": { "code", "message", "details" } }`.

Golf notes hold the transcript text (`source: "speech"` or `"typed"`) and, optionally, the blob path of the recording. Turning audio into text (Azure Speech) is not in this API yet.

## Dev sample data

The plan is in the project's `mvp/dev-sample-data.md`. Instructor Michael Kathie with a four-lesson catalogue; his students Sarah Farrad and Jon Augusta; past, cancelled, requested and upcoming lessons; golf notes; and messages, including Site Admin welcomes. Profiles include birthday, phone (555-555-01xx) and bio.

- **Super user:** the first `ADMIN_EXTERNAL_IDS` account (Ken). The seed makes it an admin and an instructor (with its own one-lesson catalogue and, the first time, a new instructor key), and Michael's student with a lesson, a note and an upcoming lesson. It is a real account: a reset removes only the sample rows attached to it. Without `ADMIN_EXTERNAL_IDS` the rest still loads.
- **Messages:** students and their instructor message each other. Admins send as Site Admin from `manage/messages`; replies go to the shared Site Admin inbox, never to an admin's personal conversations.
- Every sample account is flagged `users.is_seed`, and sample rows on real accounts have their own `is_seed`; a reset deletes exactly those and leaves everything created after deployment alone. Loading twice adds nothing.
- In Dev, as an admin: `POST /api/manage/seed` (or `{ "reset": true }`). The response lists the sample accounts and the instructor keys it issued.
- To sign in as a sample person, create a test login in the Dev External ID tenant with that person's sample email (the project's `mvp/external-id-dev-test-users.sh` does Michael, Sarah and Jon). On its first sign-in it takes over the sample account. Sample emails come from `SEED_EMAIL_TEMPLATE` (`{name}` is `michael`, `sarah`, `jon`); Dev uses `kobalt84+{name}@outlook.com`.
- Seeding is refused unless `BLUGREEN_ENV` is `dev` or `local`.

## Settings

| Setting | Where it comes from |
| --- | --- |
| `BLUGREEN_ENV`, `POSTGRES_HOST`, `POSTGRES_DATABASE`, `POSTGRES_USER`, `AZURE_CLIENT_ID` | `infra/main.bicep` |
| `AUTH_AUTHORITY` | `https://<subdomain>.ciamlogin.com/<tenant id>` of the External ID tenant (`authAuthority` param) |
| `AUTH_AUDIENCE` | The API app registration's client ID; comma-separate to accept more (`authAudience`) |
| `AUTH_REQUIRED_SCOPE` | `access_as_user` (`authRequiredScope`) |
| `ADMIN_EXTERNAL_IDS` | Your own `oid` in the External ID tenant (`adminExternalIds`) |
| `ADMIN_NOTIFY_EMAIL` | Inbox for instructor applications (`adminNotifyEmail`). Empty sends to the admin accounts' own emails |
| `APP_BASE_URL` | The Static Web App's address, for links in emails (set by `infra/main.bicep`) |
| `ACS_CONNECTION_STRING`, `ACS_EMAIL_SENDER` | Communication Services email (`infra/main.bicep`; the connection string is a Key Vault reference). Unset means emails are only logged |
| `SEED_EMAIL_TEMPLATE` | Optional (`seedEmailTemplate`) |
| `DATABASE_URL` | Local only: a password connection string instead of Entra sign-in |
| `AUTH_DEV_BYPASS` | Local only (`BLUGREEN_ENV=local`): trust `X-Dev-User: <id>\|<email>\|<name>` instead of a token |

Until `AUTH_AUTHORITY` and `AUTH_AUDIENCE` are set, signed-in routes answer `503 auth_not_configured`; `health` still works.

## Working locally

```bash
cd api
npm install
npm test                      # needs PostgreSQL; TEST_DATABASE_URL, default postgres://dev:dev@localhost:5432/blugreen_test
npm run build
cp local.settings.example.json local.settings.json
npm start                     # needs Azure Functions Core Tools 4
```

Against Azure from your machine (your IP in `postgresAllowedIpRanges`, you as a PostgreSQL Entra admin, `az login`):

```bash
POSTGRES_HOST=psql-blugreen-mvp-dev.postgres.database.azure.com POSTGRES_USER='<your sign-in name>' \
  BLUGREEN_ENV=dev npm run db:seed        # or db:migrate, db:seed:reset
```

## Deploying

**Actions > api-deploy > Run workflow**, environment `dev`. It builds, deploys to `func-blugreen-mvp-dev`, starts PostgreSQL if it is stopped, and waits for `/api/health` to answer 200. `api-ci` runs the tests on every pull request that touches `api/`.
