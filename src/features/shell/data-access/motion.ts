import type { WithSpringConfig } from 'react-native-reanimated'

/**
 * The one spring for anything a tap sets off: a button settling back, the tab pill sliding over.
 * Nothing was thrown, so it arrives without overshooting. Reanimated skips it by itself when the
 * phone's Reduce Motion setting is on.
 */
export const TAP_SPRING: WithSpringConfig = { dampingRatio: 1, duration: 350 }
