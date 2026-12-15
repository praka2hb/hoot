// Browser stand-in for the parts of expo-notifications that throw on web. Everything else passes through.
export * from '../node_modules/expo-notifications'

const subscription = { remove() {} }
export const useLastNotificationResponse = () => null
export const addNotificationReceivedListener = () => subscription
export const addNotificationResponseReceivedListener = () => subscription
export const setNotificationHandler = () => {}
