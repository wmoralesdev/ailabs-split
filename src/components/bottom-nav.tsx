import { Link, useRouterState } from "@tanstack/react-router"
import type { LinkProps } from "@tanstack/react-router"
import { HugeiconsIcon } from "@hugeicons/react"
import type { IconSvgElement } from "@hugeicons/react"
import {
  ContactBookIcon,
  Home01Icon,
  UserCircleIcon,
} from "@hugeicons/core-free-icons"

import { cn } from "@/lib/utils"

export type BottomNavItem = {
  key: string
  label: string
  icon: IconSvgElement
  link: LinkProps
  /** Whether this tab owns the current path. */
  match: (pathname: string) => boolean
}

/**
 * Three destinations, never actions (those float above it). It sits at the
 * end of the viewport-locked frame, not `position: fixed`, so iOS never drags
 * it around while scrolling.
 */
export function BottomNav({
  items,
  label,
}: {
  items: readonly BottomNavItem[]
  label: string
}) {
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  })

  return (
    <nav
      aria-label={label}
      className="z-30 shrink-0 border-t border-foreground/10 bg-background/90 pb-[env(safe-area-inset-bottom,0px)] backdrop-blur-xl"
    >
      <ul className="mx-auto flex h-16 max-w-content items-stretch px-2">
        {items.map((item) => {
          const active = item.match(pathname)
          return (
            <li key={item.key} className="flex min-w-0 flex-1">
              <Link
                {...item.link}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-2xl text-[11px] leading-none font-medium transition-colors outline-none select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                  active
                    ? "text-foreground"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    "flex h-8 w-16 items-center justify-center rounded-full transition-colors duration-200",
                    active &&
                      "bg-[color-mix(in_srgb,var(--primary)_14%,transparent)] text-primary"
                  )}
                >
                  <HugeiconsIcon
                    icon={item.icon}
                    size={22}
                    strokeWidth={active ? 2.1 : 1.8}
                  />
                </span>
                <span className="max-w-full truncate px-0.5">{item.label}</span>
              </Link>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}

const APP_ITEMS: readonly BottomNavItem[] = [
  {
    key: "home",
    label: "Home",
    icon: Home01Icon,
    link: { to: "/", search: { stay: true } },
    match: (path) => path === "/",
  },
  {
    key: "contacts",
    label: "Contacts",
    icon: ContactBookIcon,
    link: { to: "/contacts" },
    match: (path) => path.startsWith("/contacts"),
  },
  {
    key: "you",
    label: "You",
    icon: UserCircleIcon,
    link: { to: "/account" },
    match: (path) => path.startsWith("/account"),
  },
]

/** Home · Contacts · You — the app outside a room. */
export function AppBottomNav() {
  return <BottomNav items={APP_ITEMS} label="Split" />
}
