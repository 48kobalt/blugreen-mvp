// Key Vault for web push keys, the calendar link signing key and service keys that have
// no Microsoft Entra option. RBAC only, no access policies.
targetScope = 'resourceGroup'

param name string
param location string
param tags object

@description('Days a deleted vault stays recoverable (7 to 90). Purge protection is on, so the name stays reserved this long after a delete.')
@minValue(7)
@maxValue(90)
param softDeleteRetentionInDays int = 7

@description('Principal ID of the API identity. Empty skips its role assignment.')
param apiPrincipalId string = ''

@description('Also let the API identity write secrets (Dev test-login passwords). Dev only.')
param apiWritesSecrets bool = false

@description('Object ID of a person who manages secrets. Empty skips it.')
param adminObjectId string = ''

@allowed([
  'User'
  'Group'
])
param adminPrincipalType string = 'User'

var keyVaultSecretsUser = '4633458b-17de-408a-b874-0445c86b69e6'
var keyVaultSecretsOfficer = 'b86a8fe4-44ce-4948-aee5-eccb2c155cd7'

resource vault 'Microsoft.KeyVault/vaults@2024-11-01' = {
  name: name
  location: location
  tags: tags
  properties: {
    tenantId: tenant().tenantId
    sku: {
      family: 'A'
      name: 'standard'
    }
    enableRbacAuthorization: true
    enableSoftDelete: true
    softDeleteRetentionInDays: softDeleteRetentionInDays
    // Required by the landing zone policy "Key vaults should have deletion protection enabled".
    enablePurgeProtection: true
    publicNetworkAccess: 'Enabled'
    networkAcls: {
      defaultAction: 'Allow'
      bypass: 'AzureServices'
    }
  }
}

resource apiSecretsUser 'Microsoft.Authorization/roleAssignments@2022-04-01' = if (!empty(apiPrincipalId)) {
  name: guid(vault.id, apiPrincipalId, keyVaultSecretsUser)
  scope: vault
  properties: {
    principalId: apiPrincipalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', keyVaultSecretsUser)
  }
}

resource apiSecretsOfficer 'Microsoft.Authorization/roleAssignments@2022-04-01' = if (!empty(apiPrincipalId) && apiWritesSecrets) {
  name: guid(vault.id, apiPrincipalId, keyVaultSecretsOfficer)
  scope: vault
  properties: {
    principalId: apiPrincipalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', keyVaultSecretsOfficer)
  }
}

resource adminSecretsOfficer 'Microsoft.Authorization/roleAssignments@2022-04-01' = if (!empty(adminObjectId)) {
  name: guid(vault.id, adminObjectId, keyVaultSecretsOfficer)
  scope: vault
  properties: {
    principalId: adminObjectId
    principalType: adminPrincipalType
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', keyVaultSecretsOfficer)
  }
}

output name string = vault.name
output uri string = vault.properties.vaultUri
