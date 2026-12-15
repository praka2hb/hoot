// Browser-only start-up file: Metro picks this over polyfill.js when bundling for web.
// Browsers already have Web Crypto, so react-native-quick-crypto is not installed here.
import { Platform } from 'react-native'

// heroui-native reads Platform.constants.reactNativeVersion, which react-native-web does not define.
Platform.constants ??= { reactNativeVersion: { major: 0, minor: 88, patch: 0 } }

// On Android the Urbanist font is built into the APK; in a browser it has to be declared as a web font.
const faces = [
  [400, require('@expo-google-fonts/urbanist/400Regular/Urbanist_400Regular.ttf')],
  [500, require('@expo-google-fonts/urbanist/500Medium/Urbanist_500Medium.ttf')],
  [600, require('@expo-google-fonts/urbanist/600SemiBold/Urbanist_600SemiBold.ttf')],
  [700, require('@expo-google-fonts/urbanist/700Bold/Urbanist_700Bold.ttf')],
  [800, require('@expo-google-fonts/urbanist/800ExtraBold/Urbanist_800ExtraBold.ttf')],
]
const assetUrl = (asset) => (typeof asset === 'string' ? asset : (asset?.uri ?? asset?.default?.uri ?? asset?.default))
if (typeof document !== 'undefined') {
  const style = document.createElement('style')
  style.textContent = faces
    .map(([weight, asset]) => [weight, assetUrl(asset)])
    .filter(([, url]) => typeof url === 'string')
    .map(([weight, url]) => `@font-face{font-family:Urbanist;font-weight:${weight};font-display:swap;src:url("${url}")}`)
    .join('')
  document.head.append(style)
}
