const { getDefaultConfig } = require('expo/metro-config')
const { withUniwindConfig } = require('uniwind/metro') // make sure this import exists
const path = require('path')

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname)

// Apply uniwind modifications before exporting
const uniwindConfig = withUniwindConfig(config, {
  // relative path to your global.css file
  cssEntryFile: './src/global.css',
  // optional: path to typings
  dtsFile: './src/uniwind-types.d.ts',
})

// Cache transforms per project; the machine-wide Metro cache can serve stale transforms from other projects.
uniwindConfig.cacheStores = ({ FileStore }) => [
  new FileStore({ root: path.join(__dirname, 'node_modules', '.cache', 'metro') }),
]

// Local browser preview only: swap phone-only modules for stand-ins when bundling for web.
const webShims = {
  '@solana-mobile/seeker-connect-react-native': path.join(__dirname, 'web-shims', 'seeker-connect.js'),
  'expo-notifications': path.join(__dirname, 'web-shims', 'expo-notifications.js'),
}
const upstreamResolveRequest = uniwindConfig.resolver.resolveRequest
uniwindConfig.resolver.resolveRequest = (context, moduleName, platform) => {
  if (platform === 'web' && webShims[moduleName]) return { filePath: webShims[moduleName], type: 'sourceFile' }
  return (upstreamResolveRequest ?? context.resolveRequest)(context, moduleName, platform)
}

module.exports = uniwindConfig
