import { useState } from "react"
import { Link } from "@tanstack/react-router"

import { InvitePanel } from "@/components/invite-panel"
import { MyPayLine, PayProfileSheet } from "@/components/pay-profile-sheet"
import { RoomExitControl } from "@/components/room-exit-control"
import { parseRoomKind } from "@/lib/room-kind"
import type { RoomDto } from "@/server/rooms"

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("")
}

/**
 * People tab for a trip or a bill: the invite, who's in, your own seat, and
 * hiding or deleting the room. Everything about "who" in one place.
 */
export function RoomPeople({
  room,
  memberId,
  switchIdentity,
}: {
  room: RoomDto
  memberId: string
  switchIdentity: () => void
}) {
  const kind = parseRoomKind(room.kind)
  const me = room.members.find((member) => member.id === memberId) ?? null
  const [payOpen, setPayOpen] = useState(false)
  const count = room.members.length
  const where = kind === "DINNER" ? "at the table" : "on this trip"

  return (
    <main className="page-gutter mx-auto max-w-content pt-2">
      <h1 className="truncate font-display text-[34px] leading-tight font-bold tracking-tight">
        {room.name}
      </h1>
      <p className="mt-0.5 text-[15px] text-muted-foreground">
        People · {count} {where}
      </p>

      <InvitePanel
        code={room.code}
        name={room.name}
        kind={room.kind}
        meName={me?.name}
        members={room.canEdit ? room.members : undefined}
      />

      <section className="mt-8" aria-labelledby="who-heading">
        <h2 id="who-heading" className="group-label">
          {kind === "DINNER" ? "At the table" : "On the trip"}
        </h2>
        <ul className="group-list mt-1">
          {room.members.map((member) => {
            const self = member.id === memberId
            return (
              <li key={member.id} className="group-row gap-3">
                <span
                  aria-hidden
                  className={
                    self
                      ? "flex size-9 shrink-0 items-center justify-center rounded-full bg-primary text-[12px] font-semibold text-primary-foreground"
                      : "flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-[12px] font-semibold text-foreground"
                  }
                >
                  {initials(member.name)}
                </span>
                {self ? (
                  <>
                    <button
                      type="button"
                      className="min-w-0 flex-1 rounded-sm py-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={() => setPayOpen(true)}
                    >
                      <span className="block truncate text-[15px] font-medium">
                        {member.name}
                        <span className="font-normal text-muted-foreground">
                          {" "}
                          · you
                        </span>
                      </span>
                      <MyPayLine pay={member.pay ?? null} />
                    </button>
                    <button
                      type="button"
                      onClick={switchIdentity}
                      className="text-action min-h-11 shrink-0 px-1 text-[15px]"
                    >
                      Not you?
                    </button>
                  </>
                ) : (
                  <span className="min-w-0 flex-1 truncate text-[15px] font-medium">
                    {member.name}
                  </span>
                )}
              </li>
            )
          })}
        </ul>
        {kind === "DINNER" && room.canEdit ? (
          <p className="group-footer">
            Add or rename people on the{" "}
            <Link
              to="/r/$code"
              params={{ code: room.code }}
              className="font-medium text-primary underline-offset-4 hover:underline"
            >
              bill
            </Link>
            , next to the items.
          </p>
        ) : null}
      </section>

      <div className="mt-8 mb-4">
        <RoomExitControl
          code={room.code}
          name={room.name}
          kind={room.kind}
          owned={room.owned}
          placement="page"
        />
      </div>

      <PayProfileSheet
        room={room}
        member={payOpen ? me : null}
        viewerMemberId={memberId}
        open={payOpen && me != null}
        onOpenChange={setPayOpen}
      />
    </main>
  )
}
