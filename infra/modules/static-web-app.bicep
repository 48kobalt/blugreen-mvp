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

@description('Custom domain, e.g. dev.blugreengolf.com. Its CNAME must point at the default host name first; Azure then issues and renews a free certificate. Empty for none.')
param customDomain string = ''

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

resource domain 'Microsoft.Web/staticSites/customDomains@2024-11-01' = if (!empty(customDomain)) {
  parent: site
  name: empty(customDomain) ? 'none' : customDomain
  properties: {
    validationMethod: 'cname-delegation'
  }
}

output name string = site.name
output defaultHostName string = site.properties.defaultHostname
@description('The address people use: the custom domain when there is one.')
output publicHostName string = empty(customDomain) ? site.properties.defaultHostname : customDomain
