// SignalR Service in serverless mode for live messages and in-app notifications.
targetScope = 'resourceGroup'

param name string
param location string
param tags object

@allowed([
  'Free_F1'
  'Standard_S1'
  'Premium_P1'
])
param skuName string = 'Free_F1'

param capacity int = 1

@description('Browser origins allowed to connect, such as the Static Web App address.')
param allowedOrigins array

@description('Principal ID of the API identity. Empty skips its role assignment.')
param apiPrincipalId string = ''

var signalRAppServer = '420fcaa2-552c-430f-98ca-3264be4806c7'

resource signalR 'Microsoft.SignalRService/signalR@2024-03-01' = {
  name: name
  location: location
  tags: tags
  kind: 'SignalR'
  sku: {
    name: skuName
    capacity: capacity
  }
  properties: {
    features: [
      {
        flag: 'ServiceMode'
        value: 'Serverless'
      }
    ]
    cors: {
      allowedOrigins: allowedOrigins
    }
    publicNetworkAccess: 'Enabled'
    disableLocalAuth: true
    disableAadAuth: false
  }
}

resource apiAppServer 'Microsoft.Authorization/roleAssignments@2022-04-01' = if (!empty(apiPrincipalId)) {
  name: guid(signalR.id, apiPrincipalId, signalRAppServer)
  scope: signalR
  properties: {
    principalId: apiPrincipalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', signalRAppServer)
  }
}

output name string = signalR.name
output serviceUri string = 'https://${signalR.properties.hostName}'
