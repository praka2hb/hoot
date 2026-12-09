import { Vibration } from 'react-native'

/** A short tick under the finger for actions that commit something. */
export function haptic(ms = 8) {
  Vibration.vibrate(ms)
}
