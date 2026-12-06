import { useEffect, useRef, useState } from "react"
import type { ReactNode } from "react"
import { Link } from "@tanstack/react-router"
import type { LinkProps } from "@tanstack/react-router"
import { HugeiconsIcon } from "@hugeicons/react"
import { ArrowLeft01Icon } from "@hugeicons/core-free-icons"

import {
  findScrollParent,
  readScrollTop,
  subscribeScroll,
} from "@/lib/scroll-parent"
import { cn } from "@/lib/utils"

const SCROLL_THRESHOLD = 12

/** Whether the pane under the bar has scrolled past the frosted-glass threshold. */
function useScrolled() {
  const hostRef = useRef<HTMLElement>(null)
  const [scrolled, setScrolled] = useState(false)

  useEffect(() => {
    // The bar sits beside the pane; the shell marker points at it.
    const pane = findScrollParent(hostRef.current)
    function onScroll() {
      setScrolled(readScrollTop(pane) > SCROLL_THRESHOLD)
    }
    onScroll()
    return subscribeScroll(pane, onScroll)
  }, [])

  return { scrolled, hostRef }
}

/**
 * Back, always labeled with where it goes ("Home", the room's name, "You"),
 * so it reads as a button and never needs a title next to it.
 */
export function BackButton({
  label,
  link,
}: {
  label: string
  link: LinkProps
}) {
  return (
    <Link
      {...link}
      aria-label={`Back to ${label}`}
      className="btn-tint -ml-1 inline-flex h-9 max-w-[16rem] min-w-0 items-center gap-1 rounded-full pr-3.5 pl-2 text-[15px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <HugeiconsIcon
        icon={ArrowLeft01Icon}
        size={18}
        strokeWidth={2.2}
        className="shrink-0"
      />
      <span className="truncate">{label}</span>
    </Link>
  )
}

/**
 * The quiet top bar: the way back (or the brand) on the left, at most a
 * status and the avatar on the right. Titles live in the page, never here.
 */
export function TopBar({
  leading,
  trailing,
}: {
  leading?: ReactNode
  trailing?: ReactNode
}) {
  const { scrolled, hostRef } = useScrolled()

  return (
    <header
      ref={hostRef}
      className={cn(
        "z-30 shrink-0 border-b border-transparent pt-[env(safe-area-inset-top,0px)] transition-colors duration-200",
        scrolled && "border-foreground/10 bg-background/80 backdrop-blur-xl"
      )}
    >
      <div className="page-gutter mx-auto flex h-14 max-w-content items-center gap-2">
        <div className="flex min-w-0 flex-1 items-center">{leading}</div>
        {trailing ? (
          <div className="flex shrink-0 items-center gap-2">{trailing}</div>
        ) : null}
      </div>
    </header>
  )
}
