import { useRouter } from 'expo-router'
import { type ComponentRef, useRef, useState } from 'react'
import { Modal, Pressable, ScrollView, useWindowDimensions, View } from 'react-native'
import { useReducedMotion } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { haptic } from '@/features/shell/data-access/haptic'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { ShellUiPress } from '@/features/shell/ui/shell-ui-press'
import { Text } from '@/features/shell/ui/text'
import { STARTER_AGENTS } from '@/features/swarm/data-access/starter-agents'
import { $firstAgentSeen, createBot } from '@/features/swarm/data-access/swarm-store'
import { AgentPortrait } from './agent-portrait'

export function FirstAgent() {
  const router = useRouter()
  const { width, height } = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const { backgroundColor, foregroundColor, mutedColor } = useTheme()
  const reduced = useReducedMotion()
  const pager = useRef<ComponentRef<typeof ScrollView>>(null)
  const [index, setIndex] = useState(0)
  const [playing, setPlaying] = useState(0)
  const selected = STARTER_AGENTS[index].design
  const side = Math.min(218, width * 0.52, Math.max(128, (height - insets.top - insets.bottom) * 0.29))

  function skip() {
    $firstAgentSeen.set(true)
  }

  function start() {
    if ($firstAgentSeen.get()) return
    haptic()
    const bot = createBot(selected)
    router.push({ pathname: '/bot/[id]', params: { id: bot.id } })
  }

  return (
    <Modal
      visible
      animationType={reduced ? 'none' : 'fade'}
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={skip}
    >
      <ScrollView
        style={{ backgroundColor }}
        contentContainerStyle={{ flexGrow: 1, paddingTop: insets.top, paddingBottom: insets.bottom + 10 }}
        showsVerticalScrollIndicator={false}
        bounces={false}
      >
        <Pressable
          accessibilityLabel="Skip agent selection"
          accessibilityRole="button"
          onPress={skip}
          style={{ alignSelf: 'flex-end', marginRight: 18, minHeight: 48, minWidth: 48, justifyContent: 'center' }}
        >
          <Text style={{ color: mutedColor, fontSize: 16, fontWeight: '600', textAlign: 'center' }}>Skip</Text>
        </Pressable>
        <Text
          accessibilityRole="header"
          style={{
            marginTop: 16,
            paddingHorizontal: 20,
            fontWeight: '700',
            fontSize: 29,
            letterSpacing: -0.7,
            color: foregroundColor,
            textAlign: 'center',
          }}
        >
          Meet your first agent
        </Text>
        <View style={{ flexGrow: 1, justifyContent: 'center', paddingVertical: 12 }}>
          <ScrollView
            ref={pager}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            style={{ flexGrow: 0 }}
            onLayout={() => pager.current?.scrollTo({ x: width * index, animated: false })}
            onMomentumScrollEnd={({ nativeEvent }) => {
              // Android can round the final offset to a physical pixel.
              const page = Math.round(nativeEvent.contentOffset.x / width)
              if (page >= 0 && page < STARTER_AGENTS.length) setPlaying(page)
            }}
            onScroll={({ nativeEvent }) => {
              const offset = nativeEvent.contentOffset.x
              const page = Math.round(offset / width)
              if (page < 0 || page >= STARTER_AGENTS.length) return
              setIndex(page)
              if (Math.abs(offset - page * width) < 1) setPlaying(page)
            }}
            scrollEventThrottle={16}
          >
            {STARTER_AGENTS.map(({ id, design, summary }, page) => (
              <View
                key={id}
                accessible
                accessibilityElementsHidden={page !== index}
                importantForAccessibility={page === index ? 'yes' : 'no-hide-descendants'}
                style={{ width, alignItems: 'center', paddingHorizontal: 28, paddingTop: side * 0.13 }}
              >
                <View style={{ paddingBottom: side * 0.43 }}>
                  <AgentPortrait id={id} avatar={design.avatar} side={side} active={!reduced && page === playing} />
                </View>
                <Text
                  style={{
                    fontSize: 24,
                    fontWeight: '700',
                    letterSpacing: -0.4,
                    color: foregroundColor,
                    textAlign: 'center',
                  }}
                >
                  {design.name}
                </Text>
                <Text
                  style={{
                    marginTop: 9,
                    maxWidth: 320,
                    color: mutedColor,
                    fontSize: 17,
                    fontWeight: '500',
                    lineHeight: 23,
                    textAlign: 'center',
                  }}
                >
                  {summary}
                </Text>
              </View>
            ))}
          </ScrollView>
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'center', marginBottom: 10 }}>
          {STARTER_AGENTS.map(({ id, design }, page) => (
            <Pressable
              key={id}
              accessibilityRole="button"
              accessibilityLabel={design.name}
              accessibilityState={{ selected: index === page }}
              onPress={() => pager.current?.scrollTo({ x: page * width, animated: !reduced })}
              style={{ width: 28, height: 44, alignItems: 'center', justifyContent: 'center' }}
            >
              <View
                style={{
                  backgroundColor: index === page ? foregroundColor : mutedColor,
                  opacity: index === page ? 1 : 0.26,
                  width: index === page ? 18 : 7,
                  height: 7,
                  borderRadius: 4,
                }}
              />
            </Pressable>
          ))}
        </View>
        <View style={{ alignSelf: 'center', width: '100%', maxWidth: 488, paddingHorizontal: 24, gap: 6 }}>
          <ShellUiPress
            accessibilityRole="button"
            accessibilityHint={`Start a chat with ${selected.name}`}
            onPress={start}
            style={{
              backgroundColor: foregroundColor,
              borderRadius: 50,
              minHeight: 54,
              paddingVertical: 16,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text style={{ color: backgroundColor, fontSize: 18, fontWeight: '700' }}>Start Chat</Text>
          </ShellUiPress>
          <ShellUiPress
            accessibilityRole="button"
            onPress={() => {
              skip()
              router.push('/new')
            }}
            style={{ minHeight: 48, alignItems: 'center', justifyContent: 'center' }}
          >
            <Text style={{ fontSize: 17, fontWeight: '600', color: mutedColor }}>Create My Own</Text>
          </ShellUiPress>
        </View>
      </ScrollView>
    </Modal>
  )
}
