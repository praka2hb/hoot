// Browser stand-in for @solana-mobile/seeker-connect-react-native, which only exists on Android.
// The app already treats a missing Seeker wallet as "not available", so nothing here is ever called.
export const SeekerConnectButton = () => null
export const SeekerConnect = {
  configure: async () => {},
  walletAvailability: async () => 'unavailable',
  restore: async () => null,
}
