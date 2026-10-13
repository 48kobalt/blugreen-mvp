// Communication Services for invite emails and SMS, with an Azure-managed email domain.
// Its connection string goes into Key Vault, because the Email and SMS SDKs are simplest
// with it and nothing in GitHub or app settings then holds the key.
targetScope = 'resourceGroup'

param name string
param emailServiceName string
param tags object

@description('Where Communication Services keeps data at rest.')
param dataLocation string = 'United States'

@description('Key Vault that receives the connection string.')
param keyVaultName string

param connectionStringSecretName string = 'acs-connection-string'

resource emailService 'Microsoft.Communication/emailServices@2025-09-01' = {
  name: emailServiceName
  location: 'global'
  tags: tags
  properties: {
    dataLocation: dataLocation
  }
}

resource emailDomain 'Microsoft.Communication/emailServices/domains@2025-09-01' = {
  parent: emailService
  name: 'AzureManagedDomain'
  location: 'global'
  tags: tags
  properties: {
    domainManagement: 'AzureManaged'
    userEngagementTracking: 'Disabled'
  }
}

resource communication 'Microsoft.Communication/communicationServices@2025-09-01' = {
  name: name
  location: 'global'
  tags: tags
  properties: {
    dataLocation: dataLocation
    linkedDomains: [
      emailDomain.id
    ]
  }
}

resource vault 'Microsoft.KeyVault/vaults@2024-11-01' existing = {
  name: keyVaultName
}

resource connectionString 'Microsoft.KeyVault/vaults/secrets@2024-11-01' = {
  parent: vault
  name: connectionStringSecretName
  properties: {
    value: communication.listKeys().primaryConnectionString
  }
}

output name string = communication.name
output endpoint string = 'https://${communication.properties.hostName}'
output senderAddress string = 'DoNotReply@${emailDomain.properties.mailFromSenderDomain}'
output connectionStringSecretUri string = connectionString.properties.secretUri
