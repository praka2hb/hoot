// What a widget inside a chat thread can know about that thread without importing the chat screen: whose thread it
// is, and how to ask to be scrolled into sight when it opens.

import { type ComponentRef, createContext } from 'react'
import type { View } from 'react-native'

/** The bot whose thread the widget sits in, so what the widget does can leave a line there. */
export const ThreadBot = createContext<string | undefined>(undefined)

export type ThreadView = ComponentRef<typeof View>
type Reveal = (view: ThreadView | null) => void

let reveal: Reveal | null = null

/** The chat thread registers here how it brings a widget that has just opened into view. */
export function onThreadReveal(handler: Reveal | null) {
  reveal = handler
}

/** Called by a ticket or picker as it opens low on the screen, where its button could be out of sight. */
export function revealInThread(view: ThreadView | null) {
  reveal?.(view)
}
