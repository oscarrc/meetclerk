import type React from 'react'
import { Button as AstryxButton } from '@astryxdesign/core'
import type { LucideIcon } from 'lucide-react'

export type ButtonProps = Omit<
  React.ComponentProps<typeof AstryxButton>,
  'label' | 'icon' | 'children' | 'isIconOnly' | 'isDisabled'
> & {
  icon?: LucideIcon
  only?: boolean
  primary?: boolean
  disabled?: boolean
} & ({ children: string } | { children: React.ReactElement; 'aria-label': string })

export function Button({ children, icon: Icon, only, primary, disabled, ...props }: ButtonProps) {
  return (
    <AstryxButton
      size="lg"
      variant={primary ? 'primary' : only ? 'ghost' : 'secondary'}
      isDisabled={disabled}
      label={typeof children === 'string' ? children : (props['aria-label'] ?? '')}
      children={typeof children === 'string' ? undefined : children}
      isIconOnly={only}
      icon={Icon && <Icon size={16} />}
      {...props}
    />
  )
}
