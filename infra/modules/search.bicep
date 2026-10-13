// AI Search for the lesson notes index. Microsoft Entra roles only, no API keys.
targetScope = 'resourceGroup'

param name string
param location string
param tags object

@allowed([
  'free'
  'basic'
  'standard'
])
param skuName string = 'free'

param replicaCount int = 1

@description('Principal ID of the API identity. Empty skips the role assignments.')
param apiPrincipalId string = ''

var apiRoles = [
  '8ebe5a00-799e-43f5-93ac-243d3dce84a7' // Search Index Data Contributor
  '7ca78c08-252a-4471-8644-bb5ff32d4ba0' // Search Service Contributor (create and update indexes)
]

resource search 'Microsoft.Search/searchServices@2025-05-01' = {
  name: name
  location: location
  tags: tags
  sku: {
    name: skuName
  }
  properties: {
    replicaCount: replicaCount
    partitionCount: 1
    hostingMode: 'Default'
    publicNetworkAccess: 'enabled'
    disableLocalAuth: true
  }
}

resource apiRoleAssignments 'Microsoft.Authorization/roleAssignments@2022-04-01' = [
  for role in apiRoles: if (!empty(apiPrincipalId)) {
    name: guid(search.id, apiPrincipalId, role)
    scope: search
    properties: {
      principalId: apiPrincipalId
      principalType: 'ServicePrincipal'
      roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', role)
    }
  }
]

output name string = search.name
output endpoint string = 'https://${search.name}.search.windows.net'
