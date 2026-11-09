using 'main.bicep'

// MVP-Dev: sub-blugreen-mvp-dev (44dbd6cd-788d-42fd-b57e-486af2962c91).
// Lowest tiers throughout; see the cost estimate (about $25 a month).

param environmentName = 'dev'
param location = 'centralus'
param owner = 'Ken Osterhaus'

// The dev deployer is Contributor only, which cannot grant the API identity its data roles.
// Leave false until blugreen-platform gives id-github-mvp-dev Role Based Access Control
// Administrator with a condition (see README.md), then set true and redeploy.
param assignRoles = false

// Optional: your Microsoft Entra object ID and sign-in name, to manage Key Vault secrets
// and sign in to PostgreSQL yourself. Find them with:
//   az ad signed-in-user show --query "{id:id, upn:userPrincipalName}"
param adminObjectId = ''
param adminPrincipalName = ''

// Sign-in: the Dev External ID tenant "BluGreen Golf Dev" (values in the project's
// mvp/external-id-dev.md). authAudience is the blugreen-api-dev client ID.
param authAuthority = 'https://blugreeniddev.ciamlogin.com/6987621f-7bc0-415f-a599-4eaf93fd92d0'
param authAudience = '4fb641db-3a2b-4e93-a0ae-8d9bf9d34170'
// Ken's app account (kobalt84@outlook.com) in that tenant: the Dev admin and the seed's
// super user.
param adminExternalIds = '80e06965-660b-4aeb-865c-782ed39bc81e'
// Where instructor applications are announced (Ken's choice, 2026-10-16).
param adminNotifyEmail = 'kobalt84@outlook.com'
// Dev sample people sign in as kobalt84+michael@, +sarah@ and +jon@outlook.com, so every
// sample account's email reaches the same inbox.
param seedEmailTemplate = 'kobalt84+{name}@outlook.com'

// Invitation-only: a new account needs an invite code from the admin screen (Ken, 2026-11-08).
param requireAccessCode = true
// Account management and the sample people's test logins go through the Dev tenant's Microsoft
// Graph, as the blugreen-graph-dev app registration, which trusts id-api-blugreen-mvp-dev (no secret).
param graphTenantId = '6987621f-7bc0-415f-a599-4eaf93fd92d0'
param graphTenantDomain = 'blugreeniddev.onmicrosoft.com'
param graphClientId = '802de885-70d0-4f50-9414-426c45ac6b83'
// Dev only: the API keeps the test-login passwords in Key Vault.
param apiWritesSecrets = true

// Web push (N2): the public half of the VAPID key pair; the private half is the Key Vault secret
// vapid-private-key. Empty until the keys are made (api/README.md > Notifications).
param vapidPublicKey = 'BIONmW8SiR2DKFbpoYPgPKByTjdXz54XL4wD76FEP18rJnVXEubWGMk292f10A0kIC3XoWC2WVfleg6QYNft6Ds'

param staticWebAppSku = 'Standard'
// blugreengolf.com DNS is in Cloudflare: dev CNAME to the site's default host name, DNS only
// (grey cloud), so Azure can validate it and issue the certificate.
param customDomain = 'dev.blugreengolf.com'
param functionAlwaysReady = []
param functionMaximumInstanceCount = 40
param postgresSkuName = 'Standard_B1ms'
param postgresSkuTier = 'Burstable'
param postgresStorageSizeGB = 32
// To reach the database from your own machine, add your address, for example:
//   { name: 'ken-home', startIpAddress: '203.0.113.10', endIpAddress: '203.0.113.10' }
param postgresAllowedIpRanges = []
param storageSku = 'Standard_LRS'
param searchSku = 'free'
param signalRSku = 'Free_F1'

param chatModelName = 'gpt-4.1-mini'
param chatModelVersion = '2025-04-14'
param chatModelCapacity = 10
param embeddingModelCapacity = 10

// Keeps Dev logs inside the free 5 GB a month.
param logDailyQuotaGb = 1
