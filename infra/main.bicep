// BluGreen MVP resources for one environment (dev or prod).
//
// Deploy at the environment's subscription:
//   az deployment sub create --location centralus \
//     --template-file infra/main.bicep --parameters infra/main.dev.bicepparam
//
// Every SKU is a parameter that defaults to the lowest tier; the parameter file for each
// environment raises what it needs. Dev uses public endpoints with service firewalls and
// Microsoft Entra sign-in. Prod's virtual network and private endpoints are not in this
// template yet.
targetScope = 'subscription'

// ---------------------------------------------------------------------------------------
// Environment
// ---------------------------------------------------------------------------------------

@allowed([
  'dev'
  'prod'
])
param environmentName string

@description('Region for every regional resource.')
param location string = 'centralus'

@description('Region for the Foundry account, in case a model or Speech feature is not offered in location.')
param aiServicesLocation string = location

@description('Value of the owner tag.')
param owner string

// ---------------------------------------------------------------------------------------
// People and roles
// ---------------------------------------------------------------------------------------

@description('Grant the API identity its data roles. Needs the deployer to hold Role Based Access Control Administrator on the subscription (see README.md).')
param assignRoles bool = true

@description('Object ID of the person (or group) who administers this environment: Key Vault secrets and PostgreSQL Entra admin. Empty skips it.')
param adminObjectId string = ''

@description('Sign-in name of adminObjectId, as PostgreSQL shows it (user principal name, or the group name).')
param adminPrincipalName string = ''

@allowed([
  'User'
  'Group'
])
param adminPrincipalType string = 'User'

// ---------------------------------------------------------------------------------------
// Sign-in (Microsoft Entra External ID tenant for students and instructors)
// ---------------------------------------------------------------------------------------

@description('External ID authority the API trusts, https://<subdomain>.ciamlogin.com/<tenant id>. Empty until the tenant exists; the API then answers 503 to signed-in calls.')
param authAuthority string = ''

@description('Accepted access token audiences, comma-separated: the API app registration\'s client ID.')
param authAudience string = ''

@description('Delegated scope every access token must carry.')
param authRequiredScope string = 'access_as_user'

@description('External ID object IDs (oid) that are always app admins, comma-separated.')
param adminExternalIds string = ''

@description('Inbox that is emailed when someone applies to be an instructor, comma-separated. Empty sends to every app admin account\'s email.')
param adminNotifyEmail string = ''

@description('Dev sample-data emails, with {name} replaced by the sample person, so test logins can take over sample accounts. Empty uses the API default.')
param seedEmailTemplate string = ''

@description('A new account needs an invite code the admin made (invitation-only).')
param requireAccessCode bool = true

@description('External ID tenant ID whose Microsoft Graph the API uses to create, edit and remove sign-in logins. Empty turns account management off.')
param graphTenantId string = ''

@description('Client ID of the app registration the API signs in to Graph as (it trusts the API identity; see api/README.md).')
param graphClientId string = ''

@description('The External ID tenant\'s <name>.onmicrosoft.com domain, the issuer of email sign-in identities.')
param graphTenantDomain string = ''

@description('Fallback only: the Key Vault secret holding a client secret for graphClientId, if it cannot trust the API identity. Empty (preferred) uses the API identity, with no secret.')
param graphClientSecretName string = ''

@description('Web push (N2): the VAPID public key browsers subscribe with. Empty turns push alerts off; in-app notifications still work.')
param vapidPublicKey string = ''

@description('Web push (N2): the Key Vault secret holding the VAPID private key.')
param vapidPrivateKeySecretName string = 'vapid-private-key'

@description('Let the API identity write Key Vault secrets, for the Dev sample people\'s test-login passwords. Dev only.')
param apiWritesSecrets bool = false

// ---------------------------------------------------------------------------------------
// SKUs and sizes
// ---------------------------------------------------------------------------------------

@allowed([
  'Free'
  'Standard'
])
param staticWebAppSku string = 'Standard'

@description('Custom domain for the web app (its CNAME must already point at the site). Links in emails use it. Empty for none.')
param customDomain string = ''

@description('Link the Function App to the Static Web App as its /api backend (needs Standard).')
param linkApiToStaticWebApp bool = true

@allowed([
  512
  2048
  4096
])
param functionInstanceMemoryMB int = 2048

@minValue(40)
param functionMaximumInstanceCount int = 40

@description('Always-ready Function instances, as [{ name: \'http\', instanceCount: 1 }]. Empty means none.')
param functionAlwaysReady array = []

param postgresSkuName string = 'Standard_B1ms'

@allowed([
  'Burstable'
  'GeneralPurpose'
  'MemoryOptimized'
])
param postgresSkuTier string = 'Burstable'

param postgresStorageSizeGB int = 32

@minValue(7)
@maxValue(35)
param postgresBackupRetentionDays int = 7

@description('Extra PostgreSQL firewall rules, as { name, startIpAddress, endIpAddress }.')
param postgresAllowedIpRanges array = []

@allowed([
  'Standard_LRS'
  'Standard_ZRS'
])
param storageSku string = 'Standard_LRS'

@allowed([
  'free'
  'basic'
  'standard'
])
param searchSku string = 'free'

param searchReplicaCount int = 1

@allowed([
  'Free_F1'
  'Standard_S1'
  'Premium_P1'
])
param signalRSku string = 'Free_F1'

param signalRCapacity int = 1

@description('Chat model for the assistant and lesson summaries.')
param chatModelName string = 'gpt-4.1-mini'
param chatModelVersion string = '2025-04-14'
param chatModelSku string = 'GlobalStandard'
@description('Chat model quota in thousands of tokens per minute.')
param chatModelCapacity int = 10

param embeddingModelName string = 'text-embedding-3-small'
param embeddingModelVersion string = '1'
param embeddingModelSku string = 'GlobalStandard'
@description('Embedding model quota in thousands of tokens per minute.')
param embeddingModelCapacity int = 10

param logRetentionInDays int = 30

@description('Daily Log Analytics ingestion cap in GB. -1 means no cap.')
param logDailyQuotaGb int = -1

@minValue(7)
@maxValue(90)
param keyVaultSoftDeleteRetentionInDays int = 7

// ---------------------------------------------------------------------------------------
// Names (resource-type prefix, then blugreen-mvp-<env>)
// ---------------------------------------------------------------------------------------

var workload = 'blugreen-mvp-${environmentName}'
var names = {
  resourceGroup: 'rg-${workload}-${location}'
  apiIdentity: 'id-api-${workload}'
  logAnalytics: 'law-${workload}'
  appInsights: 'appi-${workload}'
  storage: 'stblugreenmvp${environmentName}'
  keyVault: 'kv-${workload}'
  postgres: 'psql-${workload}'
  search: 'srch-${workload}'
  signalR: 'sigr-${workload}'
  aiServices: 'aif-${workload}'
  aiProject: 'proj-blugreen-mvp'
  communication: 'acs-${workload}'
  emailService: 'ecs-${workload}'
  functionPlan: 'asp-${workload}'
  functionApp: 'func-${workload}'
  staticWebApp: 'swa-${workload}'
}

var tags = {
  env: environmentName
  workload: 'blugreen'
  owner: owner
}

var hasAdmin = !empty(adminObjectId)

// ---------------------------------------------------------------------------------------
// Resource group and API identity
// ---------------------------------------------------------------------------------------

resource rg 'Microsoft.Resources/resourceGroups@2024-11-01' = {
  name: names.resourceGroup
  location: location
  tags: tags
}

module apiIdentity 'modules/api-identity.bicep' = {
  name: 'mvp-api-identity'
  scope: rg
  params: {
    name: names.apiIdentity
    location: location
    tags: tags
  }
}

var apiPrincipalId = assignRoles ? apiIdentity.outputs.principalId : ''

// ---------------------------------------------------------------------------------------
// Monitoring, storage and secrets
// ---------------------------------------------------------------------------------------

module monitoring 'modules/monitoring.bicep' = {
  name: 'mvp-monitoring'
  scope: rg
  params: {
    workspaceName: names.logAnalytics
    appInsightsName: names.appInsights
    location: location
    tags: tags
    retentionInDays: logRetentionInDays
    dailyQuotaGb: logDailyQuotaGb
  }
}

module storage 'modules/storage.bicep' = {
  name: 'mvp-storage'
  scope: rg
  params: {
    name: names.storage
    location: location
    tags: tags
    skuName: storageSku
    apiPrincipalId: apiPrincipalId
  }
}

module keyVault 'modules/key-vault.bicep' = {
  name: 'mvp-key-vault'
  scope: rg
  params: {
    name: names.keyVault
    location: location
    tags: tags
    softDeleteRetentionInDays: keyVaultSoftDeleteRetentionInDays
    apiPrincipalId: apiPrincipalId
    apiWritesSecrets: apiWritesSecrets && environmentName == 'dev'
    adminObjectId: assignRoles ? adminObjectId : ''
    adminPrincipalType: adminPrincipalType
  }
}

// ---------------------------------------------------------------------------------------
// Data and AI
// ---------------------------------------------------------------------------------------

module postgres 'modules/postgres.bicep' = {
  name: 'mvp-postgres'
  scope: rg
  params: {
    name: names.postgres
    location: location
    tags: tags
    skuName: postgresSkuName
    skuTier: postgresSkuTier
    storageSizeGB: postgresStorageSizeGB
    backupRetentionDays: postgresBackupRetentionDays
    allowedIpRanges: postgresAllowedIpRanges
    entraAdministrators: concat(
      [
        {
          objectId: apiIdentity.outputs.principalId
          principalName: apiIdentity.outputs.name
          principalType: 'ServicePrincipal'
        }
      ],
      hasAdmin
        ? [
            {
              objectId: adminObjectId
              principalName: adminPrincipalName
              principalType: adminPrincipalType
            }
          ]
        : []
    )
  }
}

module search 'modules/search.bicep' = {
  name: 'mvp-search'
  scope: rg
  params: {
    name: names.search
    location: location
    tags: tags
    skuName: searchSku
    replicaCount: searchReplicaCount
    apiPrincipalId: apiPrincipalId
  }
}

module aiFoundry 'modules/ai-foundry.bicep' = {
  name: 'mvp-ai-foundry'
  scope: rg
  params: {
    name: names.aiServices
    projectName: names.aiProject
    location: aiServicesLocation
    tags: tags
    chatModel: {
      name: chatModelName
      version: chatModelVersion
      skuName: chatModelSku
      capacity: chatModelCapacity
    }
    embeddingModel: {
      name: embeddingModelName
      version: embeddingModelVersion
      skuName: embeddingModelSku
      capacity: embeddingModelCapacity
    }
    apiPrincipalId: apiPrincipalId
  }
}

module communication 'modules/communication.bicep' = {
  name: 'mvp-communication'
  scope: rg
  params: {
    name: names.communication
    emailServiceName: names.emailService
    tags: tags
    keyVaultName: keyVault.outputs.name
  }
}

// ---------------------------------------------------------------------------------------
// Web app, real-time messaging and API
// ---------------------------------------------------------------------------------------

module staticWebApp 'modules/static-web-app.bicep' = {
  name: 'mvp-static-web-app'
  scope: rg
  params: {
    name: names.staticWebApp
    location: location
    tags: tags
    skuName: staticWebAppSku
    customDomain: customDomain
  }
}

module signalR 'modules/signalr.bicep' = {
  name: 'mvp-signalr'
  scope: rg
  params: {
    name: names.signalR
    location: location
    tags: tags
    skuName: signalRSku
    capacity: signalRCapacity
    allowedOrigins: union(['https://${staticWebApp.outputs.defaultHostName}'], ['https://${staticWebApp.outputs.publicHostName}'])
    apiPrincipalId: apiPrincipalId
  }
}

module functionApp 'modules/function-app.bicep' = {
  name: 'mvp-function-app'
  scope: rg
  params: {
    name: names.functionApp
    planName: names.functionPlan
    location: location
    tags: tags
    identityId: apiIdentity.outputs.id
    identityClientId: apiIdentity.outputs.clientId
    storageAccountName: storage.outputs.name
    deploymentContainerUrl: storage.outputs.deploymentContainerUrl
    instanceMemoryMB: functionInstanceMemoryMB
    maximumInstanceCount: functionMaximumInstanceCount
    alwaysReady: functionAlwaysReady
    appInsightsConnectionString: monitoring.outputs.appInsightsConnectionString
    appSettings: {
      BLUGREEN_ENV: environmentName
      KEY_VAULT_URI: keyVault.outputs.uri
      STORAGE_BLOB_ENDPOINT: storage.outputs.blobEndpoint
      POSTGRES_HOST: postgres.outputs.fqdn
      POSTGRES_DATABASE: postgres.outputs.databaseName
      POSTGRES_USER: apiIdentity.outputs.name
      AZURE_OPENAI_ENDPOINT: aiFoundry.outputs.openAiEndpoint
      AZURE_AI_SERVICES_ENDPOINT: aiFoundry.outputs.endpoint
      AZURE_AI_SERVICES_REGION: aiServicesLocation
      CHAT_DEPLOYMENT: aiFoundry.outputs.chatDeploymentName
      EMBEDDING_DEPLOYMENT: aiFoundry.outputs.embeddingDeploymentName
      SEARCH_ENDPOINT: search.outputs.endpoint
      AzureSignalRConnectionString__serviceUri: signalR.outputs.serviceUri
      AzureSignalRConnectionString__credential: 'managedidentity'
      AzureSignalRConnectionString__clientId: apiIdentity.outputs.clientId
      ACS_CONNECTION_STRING: '@Microsoft.KeyVault(SecretUri=${communication.outputs.connectionStringSecretUri})'
      ACS_EMAIL_SENDER: communication.outputs.senderAddress
      AUTH_AUTHORITY: authAuthority
      AUTH_AUDIENCE: authAudience
      AUTH_REQUIRED_SCOPE: authRequiredScope
      ADMIN_EXTERNAL_IDS: adminExternalIds
      SEED_EMAIL_TEMPLATE: seedEmailTemplate
      ADMIN_NOTIFY_EMAIL: adminNotifyEmail
      APP_BASE_URL: 'https://${staticWebApp.outputs.publicHostName}'
      REQUIRE_ACCESS_CODE: string(requireAccessCode)
      GRAPH_TENANT_ID: graphTenantId
      GRAPH_CLIENT_ID: graphClientId
      GRAPH_TENANT_DOMAIN: graphTenantDomain
      VAPID_PUBLIC_KEY: vapidPublicKey
      VAPID_PRIVATE_KEY: empty(vapidPublicKey) ? '' : '@Microsoft.KeyVault(VaultName=${keyVault.outputs.name};SecretName=${vapidPrivateKeySecretName})'
      VAPID_SUBJECT: 'mailto:${empty(adminNotifyEmail) ? 'support@blugreengolf.com' : split(adminNotifyEmail, ',')[0]}'
      GRAPH_CLIENT_SECRET: empty(graphClientSecretName) ? '' : '@Microsoft.KeyVault(VaultName=${keyVault.outputs.name};SecretName=${graphClientSecretName})'
    }
  }
}

module apiLink 'modules/static-web-app-api-link.bicep' = if (linkApiToStaticWebApp && staticWebAppSku == 'Standard') {
  name: 'mvp-static-web-app-api-link'
  scope: rg
  params: {
    staticWebAppName: staticWebApp.outputs.name
    functionAppId: functionApp.outputs.id
    functionAppLocation: location
  }
}

// ---------------------------------------------------------------------------------------
// Outputs
// ---------------------------------------------------------------------------------------

output resourceGroupName string = rg.name
output staticWebAppHostName string = staticWebApp.outputs.defaultHostName
output functionAppName string = functionApp.outputs.name
output postgresHost string = postgres.outputs.fqdn
output postgresServerName string = postgres.outputs.name
output apiIdentityClientId string = apiIdentity.outputs.clientId
