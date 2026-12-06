import { useLayoutEffect } from "react"
import type { ReactNode } from "react"

import { SplitAtmosphere } from "@/components/split-atmosphere"
import { cn } from "@/lib/utils"

/**
 * Viewport-locked chrome for every screen: an optional top bar, one scrolling
 * pane, an optional floating action and the bottom bar. Only the pane scrolls,
 * which keeps iOS from dragging `position: fixed` bars around with the page.
 */
export function AppFrame({
  top,
  nav,
  fab,
  children,
}: {
  top?: ReactNode
  nav?: ReactNode
  /** The screen's main action, floating above the bottom bar. */
  fab?: ReactNode
  children: ReactNode
}) {
  useLayoutEffect(() => {
    document.documentElement.classList.add("room-lock-scroll")
    return () => document.documentElement.classList.remove("room-lock-scroll")
  }, [])

  return (
    <SplitAtmosphere className="flex h-[calc(100dvh-var(--site-notice-height,0px))] max-h-[calc(100dvh-var(--site-notice-height,0px))] flex-col overflow-hidden">
      <div
        data-app-shell
        data-bottom-nav={nav ? "" : undefined}
        className="relative flex min-h-0 flex-1 flex-col"
      >
        {top}
        <div className="relative flex min-h-0 flex-1 flex-col">
          <div
            data-app-scroll
            className={cn(
              "flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto overscroll-y-contain",
              // The last row scrolls clear of the floating action.
              fab ? "pb-24" : "pb-8",
              !nav && "pb-[calc(env(safe-area-inset-bottom,0px)+2rem)]"
            )}
          >
            <div className="flex-1">{children}</div>
          </div>
          {fab ? (
            <div className="page-gutter pointer-events-none absolute inset-x-0 bottom-4 z-20 mx-auto flex w-full max-w-content justify-end">
              {fab}
            </div>
          ) : null}
        </div>
        {nav}
      </div>
    </SplitAtmosphere>
  )
}
