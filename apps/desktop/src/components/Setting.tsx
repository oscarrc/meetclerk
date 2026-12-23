import type React from 'react'
import type { LucideIcon } from 'lucide-react'

type SettingProps = {
  icon: LucideIcon
  label: string
  description?: string
  children?: React.ReactNode
}

export function Setting({ icon: Icon, label, description, children }: SettingProps) {
  return (
    <div className="setting">
      <Icon size={16} aria-hidden="true" />
      <div className="grow">
        <strong>{label}</strong>
        {description && <p>{description}</p>}
      </div>
      {children}
    </div>
  )
}
