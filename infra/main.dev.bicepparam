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
// Your own app account's object ID (oid) in that tenant, printed by the project's
// mvp/external-id-dev-test-users.sh. Until it is set, nobody is an app admin.
param adminExternalIds = ''
// Where instructor applications are announced (Ken's choice, 2026-10-16).
param adminNotifyEmail = 'kobalt84@outlook.com'
// Dev sample people sign in as kobalt84+michael@, +sarah@ and +jon@outlook.com, so every
// sample account's email reaches the same inbox.
param seedEmailTemplate = 'kobalt84+{name}@outlook.com'

param staticWebAppSku = 'Standard'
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
