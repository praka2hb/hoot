import { Text as NativeText, TextInput as NativeTextInput, type TextInputProps, type TextProps } from 'react-native'

/** The app's typeface. Its weights are registered natively, so `fontWeight` picks the right file. */
export const FONT_FAMILY = 'Urbanist'

const font = { fontFamily: FONT_FAMILY }

// Addresses and signatures ask for `font-mono`; those keep the system monospace face.
function isMono(className: string | undefined) {
  return Boolean(className?.includes('font-mono'))
}

/** React Native's Text in the app typeface. Import this instead of the one from `react-native`. */
export function Text({ style, ...props }: TextProps) {
  return <NativeText {...props} style={isMono(props.className) ? style : [font, style]} />
}

/** React Native's TextInput in the app typeface. */
export function TextInput({ style, ...props }: TextInputProps) {
  return <NativeTextInput {...props} style={isMono(props.className) ? style : [font, style]} />
}
