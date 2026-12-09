import type { AvatarShape } from '@/features/swarm/data-access/swarm-types'

// Shape IDs are also used in saved bots and share codes.
interface OwlExpression {
  label: string
  tilt: number
  dx: number
  dy: number
  lids?: string
}
export const EXPRESSIONS: Record<AvatarShape, OwlExpression> = {
  circle: { label: 'Curious', tilt: -6, dx: 3, dy: -4 },
  star: { label: 'Skeptical', tilt: 3, dx: 1, dy: 1, lids: 'M15 29H64V52L16 38Z M63 29H109V39L63 55Z' },
  hexagon: { label: 'Side-eye', tilt: -4, dx: -7, dy: 1 },
  diamond: { label: 'Watchful', tilt: 0, dx: 0, dy: 1, lids: 'M19 31H60V46Q38 45 19 48Z M62 29H111V48Q86 44 62 46Z' },
  squircle: { label: 'Focused', tilt: 0, dx: 0, dy: 0 },
  triangle: { label: 'Winking', tilt: 7, dx: 2, dy: -2 },
}
