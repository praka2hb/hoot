import { useId } from 'react'
import { Image, View, type ImageSourcePropType, type ViewStyle } from 'react-native'
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg'

import { Text } from '@/features/shell/ui/text'

const UP = '#16A34A'
const DOWN = '#DC2626'

// The pieces that float around the bots: little clay models of what the bots work with, and
// cuts of the app itself (chat bubbles, the green/red change pill from the trending list).

/** A card surface: `useTheme().glass` plus whatever lifts it off the page. */
type Surface = ViewStyle

/** The models, and whether each is dark enough to need light behind it on a dark page. */
const PROPS = {
  bell: { dark: true, source: require('@/assets/images/landing/bell.png') },
  binoculars: { dark: false, source: require('@/assets/images/landing/binoculars.png') },
  candles: { dark: false, source: require('@/assets/images/landing/candles.png') },
  flame: { dark: false, source: require('@/assets/images/landing/flame.png') },
  hootCoin: { dark: true, source: require('@/assets/images/landing/hoot-coin.png') },
  magnifier: { dark: true, source: require('@/assets/images/landing/magnifier.png') },
  nvidia: { dark: false, source: require('@/assets/images/landing/nvidia.png') },
  shield: { dark: false, source: require('@/assets/images/landing/shield.png') },
  solana: { dark: true, source: require('@/assets/images/landing/solana.png') },
} satisfies Record<string, { dark: boolean; source: ImageSourcePropType }>

export type LandingProp = keyof typeof PROPS

/**
 * One of the models. `halo` puts a soft pool of light behind the dark ones, so a black bell
 * does not vanish into a black page.
 */
export function LandingUiProp({ halo, name, size }: { halo?: boolean; name: LandingProp; size: number }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '')
  const prop = PROPS[name]
  const glow = size * 1.7
  return (
    <View style={{ height: size, width: size }}>
      {halo && prop.dark ? (
        <Svg
          height={glow}
          style={{ left: (size - glow) / 2, position: 'absolute', top: (size - glow) / 2 }}
          viewBox="0 0 100 100"
          width={glow}
        >
          <Defs>
            <RadialGradient cx="50%" cy="50%" id={id} r="50%">
              <Stop offset="0.35" stopColor="#FFF" stopOpacity={0.2} />
              <Stop offset="1" stopColor="#FFF" stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Circle cx={50} cy={50} fill={`url(#${id})`} r={50} />
        </Svg>
      ) : null}
      <Image source={prop.source} style={{ height: size, width: size }} />
    </View>
  )
}

/** An asset the bots watch: its coin, with how far it has moved pinned to the corner. */
export function LandingUiAsset({
  change,
  down,
  halo,
  name,
  size,
  surface,
}: {
  change: string
  down?: boolean
  halo?: boolean
  name: LandingProp
  size: number
  surface: Surface
}) {
  return (
    <View style={{ height: size, width: size }}>
      <LandingUiProp halo={halo} name={name} size={size} />
      <View
        style={{
          borderRadius: size,
          bottom: -size * 0.1,
          paddingHorizontal: size * 0.14,
          paddingVertical: size * 0.05,
          position: 'absolute',
          right: -size * 0.3,
          ...surface,
        }}
      >
        <Text style={{ color: down ? DOWN : UP, fontSize: size * 0.21, fontWeight: '800' }}>{change}</Text>
      </View>
    </View>
  )
}

/**
 * A chat bubble, shaped like the ones in a bot's conversation: `mine` is the ink bubble you send,
 * otherwise it is the card a bot replies with.
 */
export function LandingUiBubble({
  children,
  ink,
  lift,
  mine,
  paper,
  size,
  surface,
}: {
  children: string
  ink: string
  /** Shadow and shine for the ink bubble, which does not use the card surface. */
  lift?: ViewStyle
  mine?: boolean
  paper: string
  size: number
  surface: Surface
}) {
  const round = size * 0.62
  const tight = size * 0.16
  return (
    <View
      style={[
        { borderRadius: round, paddingHorizontal: size * 0.44, paddingVertical: size * 0.22 },
        mine
          ? { backgroundColor: ink, borderBottomRightRadius: tight, ...lift }
          : { borderBottomLeftRadius: tight, ...surface },
      ]}
    >
      <Text style={{ color: mine ? paper : ink, fontSize: size * 0.54, fontWeight: '700', letterSpacing: -0.2 }}>
        {children}
      </Text>
    </View>
  )
}
