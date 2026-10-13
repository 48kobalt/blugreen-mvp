// Foundry (AI Services) account with one project and the chat and embedding model
// deployments. The same account serves Speech fast transcription. Key access is off, as the
// landing zone policy requires; the API signs in with its managed identity.
targetScope = 'resourceGroup'

param name string
param projectName string
param location string
param tags object

param skuName string = 'S0'

param chatModel object = {
  name: 'gpt-4.1-mini'
  version: '2025-04-14'
  skuName: 'GlobalStandard'
  capacity: 10
}

param embeddingModel object = {
  name: 'text-embedding-3-small'
  version: '1'
  skuName: 'GlobalStandard'
  capacity: 10
}

@description('Principal ID of the API identity. Empty skips the role assignments.')
param apiPrincipalId string = ''

var apiRoles = [
  '5e0bd9bd-7b93-4f28-af87-19fc36ad61bd' // Cognitive Services OpenAI User
  'f2dc8367-1007-4938-bd23-fe263f013447' // Cognitive Services Speech User
]

// Deployment names match the model names, so the API's settings read naturally.
var modelDeployments = [
  chatModel
  embeddingModel
]

resource account 'Microsoft.CognitiveServices/accounts@2025-06-01' = {
  name: name
  location: location
  tags: tags
  kind: 'AIServices'
  sku: {
    name: skuName
  }
  identity: {
    type: 'SystemAssigned'
  }
  properties: {
    customSubDomainName: name
    disableLocalAuth: true
    publicNetworkAccess: 'Enabled'
    allowProjectManagement: true
  }
}

resource project 'Microsoft.CognitiveServices/accounts/projects@2025-06-01' = {
  parent: account
  name: projectName
  location: location
  tags: tags
  identity: {
    type: 'SystemAssigned'
  }
  properties: {}
}

// One at a time, and after the project: the account rejects parallel changes
// ("Another operation is in progress").
@batchSize(1)
resource deployments 'Microsoft.CognitiveServices/accounts/deployments@2025-06-01' = [
  for m in modelDeployments: {
    parent: account
    name: m.name
    dependsOn: [
      project
    ]
    sku: {
      name: m.skuName
      capacity: m.capacity
    }
    properties: {
      model: {
        format: 'OpenAI'
        name: m.name
        version: m.version
      }
      versionUpgradeOption: 'OnceNewDefaultVersionAvailable'
    }
  }
]

resource apiRoleAssignments 'Microsoft.Authorization/roleAssignments@2022-04-01' = [
  for role in apiRoles: if (!empty(apiPrincipalId)) {
    name: guid(account.id, apiPrincipalId, role)
    scope: account
    properties: {
      principalId: apiPrincipalId
      principalType: 'ServicePrincipal'
      roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', role)
    }
  }
]

output name string = account.name
output endpoint string = account.properties.endpoint
output openAiEndpoint string = 'https://${name}.openai.azure.com/'
output projectName string = project.name
output chatDeploymentName string = deployments[0].name
output embeddingDeploymentName string = deployments[1].name
