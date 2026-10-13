// Static Web App for the mobile web app (both portals). The site content is deployed by the
// app workflow later, not by this template.
targetScope = 'resourceGroup'

param name string
param location string
param tags object

@allowed([
  'Free'
  'Standard'
])
@description('Standard is needed to link the Function App as the API.')
param skuName string = 'Standard'

resource site 'Microsoft.Web/staticSites@2024-11-01' = {
  name: name
  location: location
  tags: tags
  sku: {
    name: skuName
    tier: skuName
  }
  properties: {
    allowConfigFileUpdates: true
    stagingEnvironmentPolicy: 'Enabled'
  }
}

output name string = site.name
output defaultHostName string = site.properties.defaultHostname
