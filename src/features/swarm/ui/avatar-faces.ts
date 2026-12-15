import faces from '../../../../assets/agents/faces.json'
import type { AvatarShape } from '@/features/swarm/data-access/swarm-types'

// The first point starts the path. Each remaining triple is a cubic Bézier segment.
export const EXPRESSIONS = faces satisfies Record<AvatarShape, typeof faces.circle>

export function outline(curves: number[][][]) {
  const [start, ...segments] = curves
  return `M${start.flat().join(' ')} C${segments.flat(2).join(' ')} Z`
}
