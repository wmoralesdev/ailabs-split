import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

type SplitAtmosphereProps = {
  /** Wrapper element; defaults to `div`. Use `main` for standalone pages. */
  as?: "div" | "main"
  children: ReactNode
  className?: string
}

/** Flat paper ground behind every screen. */
export function SplitAtmosphere({
  as: Comp = "div",
  children,
  className,
}: SplitAtmosphereProps) {
  return (
    <Comp
      className={cn(
        "relative isolate min-h-[calc(100dvh-var(--site-notice-height,0px))] bg-background",
        className
      )}
    >
      {children}
    </Comp>
  )
}
