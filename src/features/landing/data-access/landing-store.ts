import { atom } from 'nanostores'

/** Set once someone chooses to look around without a wallet. Lasts until the app is closed. */
export const $landingDismissed = atom(false)
