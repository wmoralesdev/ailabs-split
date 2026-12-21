import { Navigate, createFileRoute, getRouteApi } from "@tanstack/react-router"
import { useQuery } from "@tanstack/react-query"

import { HouseRecurring } from "@/components/house/house-recurring"
import { PullToRefresh } from "@/components/pull-to-refresh"
import { Skeleton } from "@/components/ui/skeleton"
import { useOnlineStatus } from "@/lib/online-status"
import { parseRoomKind } from "@/lib/room-kind"
import { roomQueryOptions } from "@/lib/room-query"

const roomRoute = getRouteApi("/r/$code")

export const Route = createFileRoute("/r/$code/recurring")({
  component: HouseRecurringPage,
})

function HouseRecurringPage() {
  const { code } = roomRoute.useParams()
  const online = useOnlineStatus()
  const {
    data: room,
    isPending,
    refetch,
  } = useQuery(roomQueryOptions(code))

  if (!room) {
    return isPending ? (
      <main className="page-gutter mx-auto max-w-content pt-6">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="mt-6 h-16 w-full" />
      </main>
    ) : null
  }

  const kind = parseRoomKind(room.kind)
  switch (kind) {
    case "HOUSEHOLD":
      break
    case "DINNER":
    case "TRIP":
      return <Navigate to="/r/$code" params={{ code }} />
    default: {
      const _never: never = kind
      throw new Error(`Unknown room kind: ${String(_never)}`)
    }
  }

  return (
    <PullToRefresh disabled={!online} onRefresh={() => refetch()}>
      <HouseRecurring room={room} />
    </PullToRefresh>
  )
}
