import { Link, createFileRoute, getRouteApi } from "@tanstack/react-router"
import { useQuery } from "@tanstack/react-query"

import { HousePeople } from "@/components/house/house-people"
import { InvitePanel } from "@/components/invite-panel"
import { PullToRefresh } from "@/components/pull-to-refresh"
import { RoomExitControl } from "@/components/room-exit-control"
import { RoomPeople } from "@/components/room-people"
import { Skeleton } from "@/components/ui/skeleton"
import { useOnlineStatus } from "@/lib/online-status"
import { parseRoomKind } from "@/lib/room-kind"
import { useRoomIdentity } from "@/lib/room-identity"
import { roomQueryOptions } from "@/lib/room-query"
import type { RoomDto } from "@/server/rooms"

const roomRoute = getRouteApi("/r/$code")

export const Route = createFileRoute("/r/$code/people")({
  loader: async ({ params, context }) => {
    const room = await context.queryClient.ensureQueryData(
      roomQueryOptions(params.code)
    )
    if (!room) throw new Error("Room not found")
    return { room }
  },
  component: PeoplePage,
  errorComponent: ({ error }) => (
    <main className="page-gutter mx-auto flex min-h-dvh max-w-content flex-col justify-center">
      <h1 className="font-display text-3xl font-semibold">Room not found</h1>
      <p className="mt-2 text-muted-foreground">
        {error instanceof Error ? error.message : "Could not load this room"}
      </p>
      <Link
        to="/"
        search={{ stay: true }}
        className="mt-6 text-primary underline"
      >
        Back to Split
      </Link>
    </main>
  ),
})

function PeoplePage() {
  const { code } = roomRoute.useParams()
  const { memberId, switchIdentity } = useRoomIdentity()
  const online = useOnlineStatus()
  const {
    data: room,
    isPending,
    refetch,
  } = useQuery(roomQueryOptions(code, memberId))

  if (!room) {
    return isPending ? (
      <main className="page-gutter mx-auto max-w-content pt-6">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="mt-6 h-16 w-full" />
        <Skeleton className="mt-3 h-16 w-full" />
      </main>
    ) : null
  }

  return (
    <PullToRefresh disabled={!online} onRefresh={() => refetch()}>
      <PeopleBody
        room={room}
        memberId={memberId}
        switchIdentity={switchIdentity}
      />
    </PullToRefresh>
  )
}

function PeopleBody({
  room,
  memberId,
  switchIdentity,
}: {
  room: RoomDto
  memberId: string
  switchIdentity: () => void
}) {
  const kind = parseRoomKind(room.kind)
  switch (kind) {
    case "HOUSEHOLD":
      return (
        <HousePeople
          room={room}
          invite={
            <InvitePanel
              code={room.code}
              name={room.name}
              kind={room.kind}
              members={room.members}
              viewerMemberId={room.house?.viewer.memberId ?? memberId}
            />
          }
          footer={
            <RoomExitControl
              code={room.code}
              name={room.name}
              kind={room.kind}
              owned={room.owned}
              placement="page"
            />
          }
        />
      )
    case "DINNER":
    case "TRIP":
      return (
        <RoomPeople
          room={room}
          memberId={memberId}
          switchIdentity={switchIdentity}
        />
      )
    default: {
      const _never: never = kind
      throw new Error(`Unknown room kind: ${String(_never)}`)
    }
  }
}
