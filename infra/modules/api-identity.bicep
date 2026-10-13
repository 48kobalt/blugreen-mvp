// User-assigned identity the Function App runs as. Created first so every data service can
// grant it a role, and so PostgreSQL can name it as a Microsoft Entra administrator.
targetScope = 'resourceGroup'

param name string
param location string
param tags object

resource identity 'Microsoft.ManagedIdentity/userAssignedIdentities@2024-11-30' = {
  name: name
  location: location
  tags: tags
}

output id string = identity.id
output name string = identity.name
output principalId string = identity.properties.principalId
output clientId string = identity.properties.clientId
