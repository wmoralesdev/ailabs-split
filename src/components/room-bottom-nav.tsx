import {
  Home01Icon,
  Invoice03Icon,
  MoneyExchange01Icon,
  Airplane01Icon,
  UserGroupIcon,
} from "@hugeicons/core-free-icons"
import type { IconSvgElement } from "@hugeicons/react"

import { BottomNav } from "@/components/bottom-nav"
import type { BottomNavItem } from "@/components/bottom-nav"
import type { RoomKind } from "@/lib/room-kind"

/** The part of the path after `/r/$code`, so `/r/AB12CD/settle` → `/settle`. */
export function roomSubpath(pathname: string): string {
  const rest = pathname.replace(/^\/r\/[^/]+/, "").replace(/\/$/, "")
  return rest || "/"
}

/** The room's three tabs; every other room screen is pushed on top of them. */
export const ROOM_TAB_PATHS = ["/", "/settle", "/people"] as const

function at(sub: string) {
  return (pathname: string) => roomSubpath(pathname) === sub
}

const HOME_TAB: Record<RoomKind, { label: string; icon: IconSvgElement }> = {
  TRIP: { label: "Trip", icon: Airplane01Icon },
  DINNER: { label: "Bill", icon: Invoice03Icon },
  HOUSEHOLD: { label: "House", icon: Home01Icon },
}

function roomItems(code: string, kind: RoomKind): BottomNavItem[] {
  const params = { code }
  return [
    {
      key: "home",
      ...HOME_TAB[kind],
      link: { to: "/r/$code", params },
      match: at("/"),
    },
    {
      key: "settle",
      label: "Settle",
      icon: MoneyExchange01Icon,
      link: { to: "/r/$code/settle", params },
      match: at("/settle"),
    },
    {
      key: "people",
      label: "People",
      icon: UserGroupIcon,
      link: { to: "/r/$code/people", params },
      match: at("/people"),
    },
  ]
}

/** Same three tabs in every room: the room itself, Settle, People. */
export function RoomBottomNav({
  code,
  kind,
  name,
}: {
  code: string
  kind: RoomKind
  name: string
}) {
  return <BottomNav items={roomItems(code, kind)} label={name} />
}
