// PostgreSQL Flexible Server with the one app database. Microsoft Entra sign-in only: the
// API identity is an Entra administrator, so no password exists anywhere.
targetScope = 'resourceGroup'

param name string
param location string
param tags object

param databaseName string = 'blugreen'

param skuName string = 'Standard_B1ms'

@allowed([
  'Burstable'
  'GeneralPurpose'
  'MemoryOptimized'
])
param skuTier string = 'Burstable'

@description('Storage in GiB. 32 is the smallest size.')
param storageSizeGB int = 32

param version string = '16'

@minValue(7)
@maxValue(35)
param backupRetentionDays int = 7

@description('Microsoft Entra administrators, as { objectId, principalName, principalType } with principalType User, Group or ServicePrincipal.')
param entraAdministrators array

@description('Allow connections from any Azure service (the 0.0.0.0 firewall rule). Needed while the Function App has no virtual network.')
param allowAzureServices bool = true

@description('Extra firewall rules, as { name, startIpAddress, endIpAddress }, for example a developer\'s own address.')
param allowedIpRanges array = []

resource server 'Microsoft.DBforPostgreSQL/flexibleServers@2025-08-01' = {
  name: name
  location: location
  tags: tags
  sku: {
    name: skuName
    tier: skuTier
  }
  properties: {
    version: version
    storage: {
      storageSizeGB: storageSizeGB
      autoGrow: 'Disabled'
    }
    backup: {
      backupRetentionDays: backupRetentionDays
      geoRedundantBackup: 'Disabled'
    }
    highAvailability: {
      mode: 'Disabled'
    }
    authConfig: {
      activeDirectoryAuth: 'Enabled'
      passwordAuth: 'Disabled'
      tenantId: tenant().tenantId
    }
    network: {
      publicNetworkAccess: 'Enabled'
    }
  }
}

// Administrators are added one at a time; the service rejects parallel changes.
@batchSize(1)
resource administrators 'Microsoft.DBforPostgreSQL/flexibleServers/administrators@2025-08-01' = [
  for admin in entraAdministrators: {
    parent: server
    name: admin.objectId
    properties: {
      principalName: admin.principalName
      principalType: admin.principalType
      tenantId: tenant().tenantId
    }
  }
]

resource database 'Microsoft.DBforPostgreSQL/flexibleServers/databases@2025-08-01' = {
  parent: server
  name: databaseName
  dependsOn: [
    administrators
  ]
  properties: {
    charset: 'UTF8'
    collation: 'en_US.utf8'
  }
}

resource allowAzure 'Microsoft.DBforPostgreSQL/flexibleServers/firewallRules@2025-08-01' = if (allowAzureServices) {
  parent: server
  name: 'AllowAllAzureServicesAndResourcesWithinAzureIps'
  dependsOn: [
    database
  ]
  properties: {
    startIpAddress: '0.0.0.0'
    endIpAddress: '0.0.0.0'
  }
}

@batchSize(1)
resource ipRules 'Microsoft.DBforPostgreSQL/flexibleServers/firewallRules@2025-08-01' = [
  for r in allowedIpRanges: {
    parent: server
    name: r.name
    dependsOn: [
      allowAzure
    ]
    properties: {
      startIpAddress: r.startIpAddress
      endIpAddress: r.endIpAddress
    }
  }
]

output name string = server.name
output fqdn string = server.properties.fullyQualifiedDomainName
output databaseName string = database.name
