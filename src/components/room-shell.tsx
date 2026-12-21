import type { ReactNode } from "react"
import { useRouterState } from "@tanstack/react-router"
import { HugeiconsIcon } from "@hugeicons/react"
import { Share01Icon } from "@hugeicons/core-free-icons"

import { AccountButton } from "@/components/account-avatar"
import { AppFrame } from "@/components/app-frame"
import { Fab } from "@/components/fab"
import {
  ROOM_TAB_PATHS,
  RoomBottomNav,
  roomSubpath,
} from "@/components/room-bottom-nav"
import { SyncStatus } from "@/components/sync-status"
import { BackButton, TopBar } from "@/components/top-bar"
import { shareRoomLink } from "@/lib/invite-link"
import type { RoomKind } from "@/lib/room-kind"

type RoomShellProps = {
  children: ReactNode
  /** The open room; without it (loading, a bill not created yet) there is no tab bar. */
  room?: { code: string; name: string; kind: RoomKind; canAdd?: boolean }
}

function addLabel(kind: RoomKind): string | null {
  switch (kind) {
    case "TRIP":
      return "Add expense"
    case "HOUSEHOLD":
      return "Add charge"
    case "DINNER":
      // The bill's own card carries its next step (scan, assign, pay).
      return null
    default: {
      const _never: never = kind
      throw new Error(`Unknown room kind: ${String(_never)}`)
    }
  }
}

/**
 * Room chrome, one rule everywhere: on the room's tabs (the room, Settle,
 * People) back goes to Home and the tab bar shows; any screen pushed on top
 * (add, the ticket, recurring) goes back to the room and hides the bar.
 */
export function RoomShell({ children, room }: RoomShellProps) {
  const sub = useRouterState({
    select: (state) => roomSubpath(state.location.pathname),
  })
  const onTab = (ROOM_TAB_PATHS as readonly string[]).includes(sub)
  const showTabs = Boolean(room) && onTab
  const add =
    room && sub === "/" && room.canAdd !== false ? addLabel(room.kind) : null

  return (
    <AppFrame
      top={
        <TopBar
          leading={
            room && !onTab ? (
              <BackButton
                label={room.name}
                link={{ to: "/r/$code", params: { code: room.code } }}
              />
            ) : (
              <BackButton
                label="Home"
                link={{ to: "/", search: { stay: true } }}
              />
            )
          }
          trailing={
            <>
              <SyncStatus />
              {room && showTabs ? (
                <button
                  type="button"
                  aria-label={`Share link to ${room.name}`}
                  onClick={() =>
                    void shareRoomLink({
                      code: room.code,
                      name: room.name,
                      kind: room.kind,
                    })
                  }
                  className="btn-tint inline-flex size-9 items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <HugeiconsIcon icon={Share01Icon} size={18} strokeWidth={2} />
                </button>
              ) : null}
              <AccountButton />
            </>
          }
        />
      }
      nav={
        room && showTabs ? (
          <RoomBottomNav code={room.code} kind={room.kind} name={room.name} />
        ) : undefined
      }
      fab={
        room && add ? (
          <Fab
            label={add}
            link={{
              to: "/r/$code/new",
              params: { code: room.code },
              search: {},
            }}
          />
        ) : undefined
      }
    >
      {children}
    </AppFrame>
  )
}
