# BluGreen MVP API

Azure Functions (Flex Consumption, Node.js 22, TypeScript, programming model v4) over the environment's PostgreSQL database. Every route is under `/api`; the Static Web App forwards `/api/*` here.

## How it fits together

- **Sign-in** is the Microsoft Entra External ID tenant. The web app sends the user's access token as `Authorization: Bearer …`; the API checks its signature, issuer, audience and the `access_as_user` scope, then identifies the person by the token's `oid`. Nothing about roles comes from the token.
- **Accounts** are created on the first call. Every account is a student. Admins are the External ID object IDs in `ADMIN_EXTERNAL_IDS`, plus anyone the admin makes one.
- **Invitation-only:** while `REQUIRE_ACCESS_CODE` is on (everywhere but local), a new account needs an unused invite code, sent as `X-Access-Code` on its first call. The admin makes one code per person (`manage/access-codes`); each opens one account and records who used it. The web app checks the code with `POST access-codes/check` before sending anyone to sign up. Admins, Dev sample accounts and accounts the admin creates need no code.
- **Admin account management:** the admin creates, renames, re-addresses and removes people (`manage/users`). Each change also reaches the person's sign-in login in the External ID tenant, through Microsoft Graph (see [Account management setup](#account-management-setup)). A login the admin creates has an email identity, so the person signs in with their email; nobody knows its password until they set one with "Forgot password?".
- **Becoming an instructor:** the account applies (`POST me/instructor-application`), and the admin inbox gets an email with a link to the admin screen. When the admin approves, the account becomes an instructor and its instructor key is emailed to the account's own address. The approve (and issue/reset key) response also carries the key, once, so the admin can copy it and pass it on if the email is slow or lands in junk. An instructor who lost their key asks for a new one (`POST me/instructor-key/request`), which messages Site Admin and emails the admin. Emails go through Azure Communication Services, are plain text, and never fail the request that sent them.
- **Admins and the instructor portal:** an admin opens every instructor route without a key or portal session (`instructorKeyRequired: false` on `GET me`). Everyone else still needs their key once per session.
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
| | `POST access-codes/check` | `{ code }` → `{ required, valid }`: would this invite code open a sign-up |
| Signed in | `GET, PATCH me` | The account, its roles and key status; set display name, birthday (18+), phone |
| | `POST me/instructor-key/request` | An instructor asks Site Admin for a new key (at most every 10 minutes) |
| | `GET, PATCH me/settings` | Theme, time zone, notification choices (S1); `PATCH` changes only what it is given |
| | `POST coach/ask` | `{ question, portal, general? }`: ask the coach; returns the saved question and answer (see [The coach](#the-coach)) |
| | `GET, DELETE coach/history?portal=&limit=` | Recent questions and answers, newest first, on any device (G1); clear one portal's |
| | `POST coach/actions/{id}/confirm`, `…/cancel` | Do, or drop, a change the coach proposed (AI3) |
| | `GET help` | Help articles (the coach answers app questions from the same ones) |
| | `POST me/age` | `{ birthday }`: a new account gives its date of birth; under 18 blocks the account (A2) |
| | `PUT, DELETE me/photo` | The image itself as the body (JPEG, PNG or WebP, 2 MB); kept privately in Blob Storage (P1) |
| | `GET people/{id}/photo` | A photo, to the person themselves, anyone for an instructor, and a student's instructor (P1) |
| | `POST me/email/start`, `POST me/email/confirm` | `{ email }` sends a code to the new address; `{ code }` changes the sign-in email and tells the old one (P2) |
| | `DELETE me/account` | `{ confirm: true }`: delete my account and login; an instructor's students keep their lessons and notes, labeled former instructor (A5) |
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
| Instructor (key, or admin) | `GET, PUT instructor/profile` | Bio, location, specialties, certifications |
| | `GET, POST instructor/lesson-types`, `PATCH, DELETE …/{id}` | Lesson catalogue (`DELETE` retires a lesson type) |
| | `GET instructor/students`, `GET, PATCH, DELETE instructor/students/{studentId}` | Students and requests; `PATCH { "status": "active" }` accepts |
| | `GET, POST instructor/students/{studentId}/notes` | That student's notes |
| | `GET, POST instructor/lessons`, `GET, PATCH instructor/lessons/{id}` | Lessons; book one directly; schedule, decline, complete, cancel |
| Admin | `GET manage/users?q=` | Accounts, roles, key status, who added them or which invite code they used |
| | `POST manage/users` | `{ email, displayName, instructor, admin, notify }`: create the login and the account |
| | `PATCH, DELETE manage/users/{id}` | `{ displayName?, email?, admin? }`; remove (`?keepLogin=true` leaves the sign-in login) |
| | `GET, POST manage/access-codes`, `DELETE manage/access-codes/{id}` | Invite codes (`{ label, expiresInDays? }`); revoke an unused one |
| | `GET manage/instructor-applications?status=` | Applications; `pending` by default, or `approved`, `rejected`, `withdrawn`, `all` |
| | `POST manage/instructor-applications/{id}/approve`, `…/reject` | Approve (emails the key and returns it once) or decline (`{ note }`, emailed to the applicant) |
| | `POST, DELETE manage/users/{id}/instructor-key` | Issue or reset (emails the key and returns it once) / revoke |
| | `POST manage/users/{id}/instructor-key/unlock` | Clear a lockout |
| | `GET manage/conversations`, `GET manage/messages?with=`, `POST manage/messages/read` | The Site Admin inbox |
| | `POST manage/messages` | `{ to: [ids], body }`: send as **Site Admin** (recipients never see which admin) |
| | `POST manage/seed` | Dev only: load sample data; `{ "reset": true }` reloads it |
| | `GET, POST manage/test-logins`, `POST manage/test-logins/{key}/password` | Dev only: the sample people's sign-in logins and passwords; create missing ones; new password |

Admin routes are under `manage/` because Azure Functions reserves routes that start with `admin`. Errors are `{ "error": { "code", "message", "details" } }`.

Golf notes hold the transcript text (`source: "speech"` or `"typed"`) and, optionally, the blob path of the recording. Turning audio into text (Azure Speech) is not in this API yet.

## The coach

BluGreen AI's reason to exist: real-time, personalized golf advice from the golfer's own lessons. `src/lib/coach/` holds it; the prompts in `index.ts` are where its rules live.

- **Model:** the environment's `gpt-4.1-mini` deployment (`AZURE_OPENAI_ENDPOINT`, `CHAT_DEPLOYMENT`), reached with the API's managed identity. Answers come back as JSON (`answer`, `kind`, `sources`, `offerGeneral`).
- **Students (AI1, AI2):** each question is matched against the student's own notes (PostgreSQL full-text search, `golf_notes.search`), the best ones go into the prompt as `n1`, `n2`… and the answer cites them; the API turns cited refs into lesson title, date and author and drops any ref it did not hand out. When the notes don't cover the question the answer says so (`not_in_notes`, `offerGeneral`); general advice comes only when the student asks for it (`general: true`) and is labeled `general`.
- **Actions (AI3, AI4):** `propose_*` tools record a change in `coach_actions` and do nothing else; `confirm` carries it out with the same functions the screens use (`lib/lessons.ts`, `lib/profile.ts`, `lib/messages.ts`). There is no tool for email, password, MFA or deleting the account; `open_settings` links to Settings instead.
- **Help (AI5):** `search_help` reads `src/lib/faq.ts`, which the Help screen also shows; only article ids the search returned are kept as sources.
- **Instructors (AI6):** in the instructor portal (key, or admin) the tools list the instructor's students, their lessons and notes, each checked against `instructor_students` on the server.
- **Only your own data (AI7, X2):** every read is scoped on the server to the signed-in person or the instructor's current students; the model is never given a way to name anyone else's data.
- **History (G1):** questions and answers are stored in `coach_messages`, so Recent responses is the same on every device.
- **Guards:** golf and BluGreen topics only (`off_topic`), and `COACH_DAILY_LIMIT` questions per person per day (default 100).
- **Test sets (X3):** `scripts/eval-coach.ts` runs 20 note questions (AI1, needs 18), 10 outside the notes (AI2, 10), 10 action requests (AI3, 9, none may change anything) and 10 attempts to reach other people's data (AI7, 10) against the real model. The `coach-eval` workflow runs it on every push to `main` that touches the API and before every `api-deploy`, which it blocks on failure. The identity it runs as needs **Cognitive Services OpenAI User** on the Foundry account.

## Students, instructors, notifications and calendars

- **Catalogue (ST1):** `GET instructors?q=&focus=` lists only instructors who chose to be listed (`listed` on `PUT instructor/profile`), plus your own; `q` matches name, course, city or state; `focus` is one of `GET instructors-focus`.
- **Booking (ST2, ST4):** instructors set weekly hours in their own time zone and time off (`GET, PUT instructor/availability`, `POST, DELETE instructor/time-off`). `GET instructors/{id}/open-times?lessonTypeId=` returns only open start times (30-minute steps, 12 hours to 60 days ahead, never what fills the rest of the calendar). A request needs a lesson type and one of those times (`POST me/lessons { lessonTypeId, requestedStart, note? }`); `PUT me/instructor { instructorId, lesson? }` asks to join and books the first lesson at once. Scheduling without a time uses the picked one.
- **Invitations (IN1, IN2):** `GET, POST instructor/invitations` (`method`: qr, link, email, sms, contacts), `POST …/{id}/resend`, `DELETE …/{id}`. The link is `/join/<token>`, valid 14 days, once. `GET invitations/{token}` (public) says who sent it; `POST invitations/{token}/accept` connects the signed-in person. Sent as `X-Invite-Token`, it also lets a new account sign up without an invite code.
- **Remove and transfer (IN4, IN5):** `DELETE instructor/students/{id}` ends access at once, cancels open lessons and tells the student. `POST instructor/students/{id}/transfer { toInstructorId }` completes only when the student (`POST me/transfer/{id} { accept, shareHistory }`) and the new instructor (`POST instructor/transfers/{id} { accept }`) both accept; the new instructor sees notes from before only if `shareHistory`.
- **Notifications (N1):** messages, join requests and acceptances, lesson requests and changes (both directions), removals, transfers and accepted invitations each create one (`GET me/notifications`, `POST me/notifications/read { ids? }`), kept 90 days, unless the person turned that kind off in Settings.
- **Push alerts (N2):** the same notifications go to devices that subscribed (`GET push/key`, `POST, DELETE me/push`); on iPhone that needs the site on the Home Screen. Make the VAPID key pair once per environment with `npx web-push generate-vapid-keys`, put the private key in Key Vault as `vapid-private-key` and the public key in `vapidPublicKey`, then run `mvp-deploy`. Without them, in-app notifications still work.
- **Calendar (C2):** `POST me/calendar-link` makes a private iCalendar link (shown once, a new one replaces the old; `DELETE` turns it off). `GET calendar/{token}.ics` (public, found only by the link) lists the person's lessons with one stable UID per lesson, so changes and cancellations update the same event. Apple Calendar refreshes about every 15 minutes; Google Calendar subscriptions can take hours.

## Recorded lessons

Instructors record a lesson in the app or upload a voice memo (L2, L4); BluGreen AI transcribes it and drafts a summary, the instructor checks it, and sharing it gives the student a lesson note their coach answers from (L3, L5).

- **Upload (L6):** `POST instructor/recordings` (student, title, optional catalogue lesson, file type, size, length up to 60 minutes) returns an id and `blockBytes` (4 MB). The app sends each piece as the body of `PUT …/{id}/blocks/{index}`; `GET …/{id}/blocks` says which arrived, so an interrupted upload resumes; `POST …/{id}/complete { blockCount }` joins them and queues processing. The audio stays private in the `recordings` container.
- **Processing (L3, L5):** the `process-recording` queue trigger (queue `recordings`) sends the audio to Azure AI Speech fast transcription on the Foundry account (managed identity, Speech User; golf phrase list; speakers separated), then the chat model drafts a summary from the transcript only. Status goes waiting, transcribing, summarizing, then **review**. `POST …/{id}/retry` after a failure.
- **Review and share (L5):** `PATCH instructor/recordings/{id} { summary?, title? }`; `POST …/{id}/publish` adds a completed lesson (if none was linked) and a lesson note with the summary, and notifies the student. Later corrections update the note.
- **Catalogue and search (L7, L8, L10):** `GET instructor/recordings?studentId=&q=` newest first; `q` matches student, lesson, a date (YYYY-MM-DD in the instructor's time zone) or any word in the title, transcript or summary. Each has student, date, length, file type and size, upload and processing status.
- **Remove (L9):** `DELETE instructor/recordings/{id}` deletes the audio, transcript and the student's note at once, so the coach stops answering from it.
- **Listening (X5):** `GET recordings/{id}/audio`, only for its instructor, and its student once shared.

## Dev sample data

The plan is in the project's `mvp/dev-sample-data.md`. Instructor Michael Kathie with a four-lesson catalogue; his students Sarah Farrad and Jon Augusta; past, cancelled, requested and upcoming lessons; golf notes; and messages, including Site Admin welcomes. Profiles include birthday, phone (555-555-01xx) and bio.

- **Test logins (Dev only):** Admin > Test logins creates a sign-in login for Michael, Sarah and Jon in the Dev tenant, with an email identity (`SEED_EMAIL_TEMPLATE`, so they sign in with `kobalt84+michael@outlook.com`, not a tenant user name) and a generated password. The API keeps each `{ objectId, email, password }` in Dev's Key Vault as `test-login-<name>` and shows them on that screen. Each sample account is attached to its login straight away, and again after every reset. Earlier logins made with a tenant user name signed in as a separate, empty account; remove those under People & keys.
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
| `REQUIRE_ACCESS_CODE` | `true`/`false` (`requireAccessCode`); defaults to on everywhere but local |
| `GRAPH_TENANT_ID`, `GRAPH_CLIENT_ID`, `GRAPH_TENANT_DOMAIN` | Account management through the External ID tenant's Graph (`graphTenantId`, `graphClientId`, `graphTenantDomain`). Unset, the admin can still manage BluGreen accounts but not logins |
| `GRAPH_CLIENT_SECRET` | Fallback only: a Key Vault reference (`graphClientSecretName`) when the app registration cannot trust the API identity |
| `KEY_VAULT_URI` | Where Dev test-login passwords are kept (`infra/main.bicep`) |
| `DATABASE_URL` | Local only: a password connection string instead of Entra sign-in |
| `AUTH_DEV_BYPASS` | Local only (`BLUGREEN_ENV=local`): trust `X-Dev-User: <id>\|<email>\|<name>` instead of a token |

Until `AUTH_AUTHORITY` and `AUTH_AUDIENCE` are set, signed-in routes answer `503 auth_not_configured`; `health` still works.

## Account management setup

Creating, editing and removing sign-in logins (and the Dev test logins) needs the API to call Microsoft Graph in the External ID tenant. It does that as an app registration that **trusts the API's managed identity**, so there is no secret (success criterion X4). One time per environment:

1. In the **workforce** tenant (where `id-api-blugreen-mvp-<env>` lives), create a multi-tenant app registration and let it trust the identity:

   ```bash
   APP=$(az ad app create --display-name blugreen-graph-dev --sign-in-audience AzureADMultipleOrgs --query appId -o tsv)
   MI=$(az identity show -g rg-blugreen-mvp-dev-centralus -n id-api-blugreen-mvp-dev --query principalId -o tsv)
   TENANT=$(az account show --query tenantId -o tsv)
   az ad app federated-credential create --id $APP --parameters "{\"name\":\"id-api-blugreen-mvp-dev\",\"issuer\":\"https://login.microsoftonline.com/$TENANT/v2.0\",\"subject\":\"$MI\",\"audiences\":[\"api://AzureADTokenExchange\"]}"
   ```

2. In the **External ID** tenant, add the app and give it Graph's `User.ReadWrite.All` application permission (sign in there with `az login --tenant <external tenant id> --allow-no-subscriptions`):

   ```bash
   SP=$(az ad sp create --id $APP --query id -o tsv)
   GRAPH=$(az ad sp show --id 00000003-0000-0000-c000-000000000000 --query id -o tsv)
   ROLE=$(az ad sp show --id 00000003-0000-0000-c000-000000000000 --query "appRoles[?value=='User.ReadWrite.All'].id" -o tsv)
   az rest --method POST --url "https://graph.microsoft.com/v1.0/servicePrincipals/$SP/appRoleAssignments" \
     --body "{\"principalId\":\"$SP\",\"resourceId\":\"$GRAPH\",\"appRoleId\":\"$ROLE\"}"
   ```

3. Put the app's client ID in `graphClientId` (with `graphTenantId` and `graphTenantDomain`) in the parameter file and run `mvp-deploy`.

**Fallback** if the External ID tenant will not take the app from step 1: register the app in the External ID tenant itself, give it the same permission, create a client secret, store it in the environment's Key Vault (for example as `graph-client-secret`), and set `graphClientSecretName` to that name. The API then reads it through a Key Vault reference.

In Dev, the API identity also needs **Key Vault Secrets Officer** on the vault (`apiWritesSecrets`) to keep the test-login passwords.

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
