import type { ReactNode } from 'react'

export function Heading({ children }: { children: ReactNode }) {
  return (
    <h2 className="mt-10 text-sm font-medium tracking-wide text-muted uppercase">{children}</h2>
  )
}
