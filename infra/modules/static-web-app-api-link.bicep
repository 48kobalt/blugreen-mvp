// Links the Function App to the Static Web App, so /api/* on the site reaches it.
// Done after both exist; the link also restricts the Function App to calls through the site.
targetScope = 'resourceGroup'

param staticWebAppName string
param functionAppId string
param functionAppLocation string

resource site 'Microsoft.Web/staticSites@2024-11-01' existing = {
  name: staticWebAppName
}

resource api 'Microsoft.Web/staticSites/linkedBackends@2024-11-01' = {
  parent: site
  name: 'api'
  properties: {
    backendResourceId: functionAppId
    region: functionAppLocation
  }
}
