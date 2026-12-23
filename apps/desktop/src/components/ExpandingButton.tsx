import type { LucideIcon } from 'lucide-react'
import { Button, type ButtonProps } from './Button'

type ExpandingButtonProps = { glyph: LucideIcon; label: string } & Omit<ButtonProps, 'children'>

export function ExpandingButton({ glyph: Icon, label, ...props }: ExpandingButtonProps) {
  return (
    <Button primary className="expand-action" aria-label={label} {...props}>
      <span className="expand-content">
        <Icon size={17} aria-hidden="true" />
        <span>{label}</span>
      </span>
    </Button>
  )
}
