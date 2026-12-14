import type { AdminComponentProps } from '@easy-cms/core'
import './acme-tailwind-badge.css'

// Tailwind CSS v4 with the admin's theme (#549).
export default function Badge({ value }: AdminComponentProps<string>) {
  return (
    <span className="inline-flex rounded-ecms bg-accent-soft px-2 text-accent-ink shadow-ecms-sm ring-1 ring-border dark:bg-danger">
      {value}
      <small className="rounded-sm" />
    </span>
  )
}
