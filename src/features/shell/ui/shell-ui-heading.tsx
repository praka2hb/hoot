import { cn } from 'heroui-native/utils'
import { Text } from '@/features/shell/ui/text'

/**
 * The app's two heading sizes, so every tab titles itself the same way: `page` for the name of a
 * screen, the default for a section inside one.
 */
export function ShellUiHeading({
  children,
  className,
  page,
}: {
  children: string
  className?: string
  page?: boolean
}) {
  return (
    <Text
      accessibilityRole="header"
      className={cn('text-foreground', className)}
      style={page ? { fontSize: 30, fontWeight: '600', letterSpacing: -0.5 } : { fontSize: 22, fontWeight: '500' }}
    >
      {children}
    </Text>
  )
}
