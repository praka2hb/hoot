import type { AvatarShape } from '@/features/swarm/data-access/swarm-types'

// Eyes for the orb avatars, in a 100×100 box. Bots have no mouth or brows: two tall pill eyes,
// and the only thing that differs between them is where they are looking.

export interface AvatarGaze {
  /** What this look is called in the picker. */
  label: string
  /** Centre of the pair of eyes. */
  x: number
  y: number
}

export const EYE_WIDTH = 11
export const EYE_HEIGHT = 26
/** Distance from the centre of the pair to each eye. */
export const EYE_GAP = 13

// Keyed by the stored avatar shape so bots created before the redesign keep a stable look.
export const GAZES: Record<AvatarShape, AvatarGaze> = {
  circle: { label: 'Looking left', x: 40, y: 45 },
  diamond: { label: 'Looking ahead', x: 50, y: 45 },
  hexagon: { label: 'Looking up left', x: 41, y: 37 },
  squircle: { label: 'Looking right', x: 60, y: 45 },
  star: { label: 'Looking down', x: 50, y: 54 },
  triangle: { label: 'Looking up right', x: 59, y: 37 },
}

/** Centres of the two eyes for a gaze. */
export function eyeCentres(gaze: AvatarGaze) {
  return [gaze.x - EYE_GAP, gaze.x + EYE_GAP]
}
