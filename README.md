# blugreen-mvp

Azure resources and code for the BluGreen AI MVP: a mobile web app where students and instructors sign in, record lessons, message each other and ask the golf assistant.

The landing zone (management groups, policy, budgets, the GitHub deployment identities) lives in [`48kobalt/blugreen-platform`](https://github.com/48kobalt/blugreen-platform). Student and instructor accounts live in a separate Microsoft Entra External ID tenant, created in the portal, and are not managed here.

## What `infra/` deploys

One template, `infra/main.bicep`, deployed at the environment's subscription. It creates `rg-blugreen-mvp-<env>-centralus` and everything in it. Each environment has its own parameter file; today that is `infra/main.dev.bicepparam` for `sub-blugreen-mvp-dev`. Every SKU is a parameter that defaults to the lowest tier, so Prod reuses the same modules with a `main.prod.bicepparam` that raises them.

| Resource | Dev name | Dev SKU | Module |
| --- | --- | --- | --- |
| API identity (user-assigned) | `id-api-blugreen-mvp-dev` | | `api-identity.bicep` |
| Log Analytics + Application Insights | `law-` / `appi-blugreen-mvp-dev` | Pay-as-you-go, 30 days, 1 GB/day cap | `monitoring.bicep` |
| Storage account | `stblugreenmvpdev` | StorageV2, Standard LRS, Hot, no shared keys | `storage.bicep` |
| Key Vault | `kv-blugreen-mvp-dev` | Standard, RBAC, purge protection | `key-vault.bicep` |
| PostgreSQL Flexible Server | `psql-blugreen-mvp-dev`, database `blugreen` | Burstable B1ms, 32 GiB, v16, Entra sign-in only | `postgres.bicep` |
| AI Search | `srch-blugreen-mvp-dev` | Free, Entra roles only | `search.bicep` |
| Foundry (AI Services) | `aif-blugreen-mvp-dev`, project `proj-blugreen-mvp` | S0; `gpt-4.1-mini` and `text-embedding-3-small`, Global Standard, 10K tokens/min each; also serves Speech | `ai-foundry.bicep` |
| Communication Services + Email | `acs-` / `ecs-blugreen-mvp-dev` | Pay-as-you-go, Azure-managed email domain | `communication.bicep` |
| Static Web App | `swa-blugreen-mvp-dev` | Standard (needed to link the API) | `static-web-app.bicep` |
| SignalR Service | `sigr-blugreen-mvp-dev` | Free F1, serverless | `signalr.bicep` |
| Function App | `func-blugreen-mvp-dev` on `asp-blugreen-mvp-dev` | Flex Consumption, Node.js 22, 2,048 MB, no always-ready | `function-app.bicep` |
| API link | `swa-blugreen-mvp-dev` `/api` to the Function App | | `static-web-app-api-link.bicep` |

Dev uses public endpoints and no virtual network; Prod's VNet and private endpoints will be added to this template before Prod is deployed. There is no Azure SQL.

Everything carries the tags `env`, `workload=blugreen` and `owner`.

### How the API signs in to each service

The Function App runs as `id-api-blugreen-mvp-dev`. Storage, Key Vault, Foundry, Speech, AI Search and SignalR all have keys turned off and are reached with that identity's Microsoft Entra roles. PostgreSQL has password sign-in off; the identity is a Microsoft Entra administrator on the server and signs in as `id-api-blugreen-mvp-dev`. Communication Services is simplest to use with its connection string, so that is written to Key Vault (`acs-connection-string`) and the Function App reads it through a Key Vault reference. No secret is stored in GitHub or in app settings.

The app settings the API code reads (`POSTGRES_HOST`, `AZURE_OPENAI_ENDPOINT`, `CHAT_DEPLOYMENT`, `SEARCH_ENDPOINT` and so on) are set by `infra/main.bicep`; see the `appSettings` block there.

### Role assignments need one change in blugreen-platform

`id-github-mvp-dev` is **Contributor** on the Dev subscription, and Contributor cannot create role assignments. So `infra/main.dev.bicepparam` has `assignRoles = false`: the resources deploy, but the API identity gets none of its data roles yet, and the app cannot use Storage, Key Vault, Foundry, Search or SignalR until it does.

To turn them on, `blugreen-platform` gives `id-github-mvp-dev` (and later `id-github-mvp-prod`) **Role Based Access Control Administrator** on its subscription, with a condition that allows assigning and removing only these roles:

| Role | Why |
| --- | --- |
| Storage Blob Data Owner, Storage Queue Data Contributor, Storage Table Data Contributor | Functions host storage, package deployment, recordings and uploads |
| Key Vault Secrets User | Reading secrets and the Key Vault reference |
| Key Vault Secrets Officer | Optional, for `adminObjectId` to manage secrets |
| Cognitive Services OpenAI User, Cognitive Services Speech User | Chat, embeddings, transcription |
| Search Index Data Contributor, Search Service Contributor | Creating and filling the lesson notes index |
| SignalR App Server | Publishing live messages |

Then set `assignRoles = true` and run the deploy again.

## One-time setup

1. **Create the `dev` environment** in this repo: **Settings > Environments > New environment** named `dev`, with these environment variables (none are secrets):
   - `AZURE_CLIENT_ID`: `75689201-8123-4b06-99c7-02619a3536ff` (`id-github-mvp-dev`)
   - `AZURE_TENANT_ID`: `a473ea96-599c-4fec-b7be-984725406507`
   - `AZURE_SUBSCRIPTION_ID`: `44dbd6cd-788d-42fd-b57e-486af2962c91` (`sub-blugreen-mvp-dev`)

   Leave **Deployment branches** open, or the pull request `what-if` cannot run.
2. **Optional:** put your own Entra object ID and sign-in name in `adminObjectId` / `adminPrincipalName` to sign in to PostgreSQL yourself (and, once roles are on, manage Key Vault secrets). Add your IP to `postgresAllowedIpRanges` to connect from your machine.

## Sign-in tenant settings (External ID)

Some success criteria are met by settings in the External ID tenant (`blugreeniddev` for Dev), not by code. Set them in the [Microsoft Entra admin center](https://entra.microsoft.com), signed in to that tenant:

| Criterion | Setting |
| --- | --- |
| **A3** five failed sign-ins lock for 15 minutes | **Authentication methods > Password protection**: Lockout threshold `5`, Lockout duration `900` seconds. |
| **A3** password strength | External ID requires 8–256 characters with three of upper case, lower case, digits and symbols for local accounts; add BluGreen-specific words under *Custom banned passwords* on the same page. External ID does not offer password-history (reuse) rules. |
| **A3/P2** two-step sign-in (MFA) | **Conditional Access > New policy**: all users, the BluGreen apps, grant *Require multifactor authentication*. External ID uses an email one-time code as the second step. |
| **A4** Sign in with Google | Create an OAuth client in Google Cloud (redirect URIs `https://blugreeniddev.ciamlogin.com/<tenant id>/federation/oauth2` and `https://blugreeniddev.ciamlogin.com/blugreeniddev.onmicrosoft.com/federation/oauth2`), then **External Identities > All identity providers > Google** with its client ID and secret, and tick Google under the user flow's **Identity providers**. |
| **A4** Sign in with Apple | Needs an Apple Developer account ($99 a year): a Services ID, a key and the team ID. Then **External Identities > All identity providers > Apple**, and tick Apple under the user flow. |
| **A4** one account per email | Leave **Email** as a sign-in identifier, so a Google or Apple sign-in with an existing email reaches the same account. |
| **A6** sessions | The web app keeps people signed in across browser restarts and ends the session on Sign out. The tenant's session lifetime (Conditional Access *Sign-in frequency*) sets how long an unused session lasts. |

Once Google or Apple is ticked on the user flow, their buttons appear on the BluGreen sign-in page; the app needs no change.

## Deploying

- **On pull request:** `mvp-validate` builds and lints the Bicep, then runs `what-if` against Dev.
- **Deploy:** **Actions > mvp-deploy > Run workflow**, environment `dev`. Dev may run from any branch, so a change can be tried before merging; Prod (when added) runs from `main` only. It starts PostgreSQL first if it is stopped.
- **PostgreSQL nightly stop:** `dev-postgres-schedule` stops `psql-blugreen-mvp-dev` at 05:00 UTC every night (it runs from `main` only, after merge). Before testing, run it by hand with action `start`. A stopped server still bills storage, and Azure restarts it on its own after 7 days; the next night's run stops it again.

## The API

`api/` is the backend: Azure Functions in TypeScript over PostgreSQL, with sign-in through the External ID tenant, the student and instructor portals, the instructor key, admin endpoints and Dev sample data. See [`api/README.md`](api/README.md). Dev's sign-in tenant is already filled in; add your own app account's object ID to `adminExternalIds` in the parameter file and run `mvp-deploy` to become the app admin.

## Things to know

- **Names are global.** Storage, Key Vault, Foundry, Search, SignalR, PostgreSQL and the Function App names must be unique across Azure. If one is taken, the deploy fails on that resource and its name in `infra/main.bicep` needs a change.
- **Key Vault purge protection** is on (the landing zone policy requires it). After a vault is deleted its name stays reserved for 7 days.
- **AI Search Free** allows one Free service per subscription, 50 MB of storage and three indexes.
- **Flex Consumption as a linked Static Web Apps API** works for `/api/*` routes, but Microsoft does not list Flex Consumption among supported plans, and `rolesSource` calls are reported not to forward. The MVP keeps roles in PostgreSQL, so it does not use `rolesSource`. If linking fails, set `linkApiToStaticWebApp = false` and call the Function App directly.
- **Model and region:** if `gpt-4.1-mini`, the embedding model or Speech fast transcription is not offered in Central US, set `aiServicesLocation = 'eastus2'` (already allowed by policy).
- **Not done by this template:** deploying the web app and API code (the API deploys with `api-deploy`, see [`api/README.md`](api/README.md); the website deploys with `web-deploy`, see [`web/README.md`](web/README.md)), and the External ID tenant and its app registrations. The API creates its own PostgreSQL tables.

## Local checks

```bash
az bicep build --file infra/main.bicep
az bicep build-params --file infra/main.dev.bicepparam
az bicep lint --file infra/main.bicep
az deployment sub what-if --location centralus \
  --template-file infra/main.bicep --parameters infra/main.dev.bicepparam
```
