import { useMemo } from "react"
import { useQuery } from "@tanstack/react-query"

import { HouseRowBalance } from "@/components/house/house-row-balance"
import {
  RoomListRow,
  RoomListSection,
  RoomRowTime,
} from "@/components/room-list"
import {
  hiddenCodesQueryOptions,
  houseBalancesQueryOptions,
} from "@/lib/home-query"
import { useHiddenRoomCodes } from "@/lib/hidden-rooms"
import { formatRecentTripOpened, useRecentTrips } from "@/lib/recent-trips"
import { parseRoomKind } from "@/lib/room-kind"
import { useSignedInUserId } from "@/lib/use-auth-user"
import type { HouseRowBalanceDto } from "@/server/houses"
import type { OwnedRoomDto } from "@/server/rooms"

export function RecentTripsList({
  ownedCodes,
  yours = [],
  onChanged,
}: {
  ownedCodes: readonly string[]
  yours?: readonly OwnedRoomDto[]
  onChanged?: () => void
}) {
  const userId = useSignedInUserId()
  const trips = useRecentTrips()
  const deviceHidden = useHiddenRoomCodes()
  const owned = useMemo(() => new Set(ownedCodes), [ownedCodes])
  const yoursByCode = useMemo(() => {
    const map = new Map<string, OwnedRoomDto>()
    for (const room of yours) map.set(room.code, room)
    return map
  }, [yours])

  const hiddenQuery = useQuery({
    ...hiddenCodesQueryOptions,
    enabled: Boolean(userId),
  })

  const visibleTrips = useMemo(() => {
    const hidden = new Set(
      [...deviceHidden, ...(hiddenQuery.data ?? [])].map((code) =>
        code.toUpperCase()
      )
    )
    return trips.filter((trip) => {
      if (hidden.has(trip.code.toUpperCase())) return false
      if (parseRoomKind(trip.kind ?? "TRIP") === "HOUSEHOLD") {
        return !yoursByCode.has(trip.code)
      }
      return true
    })
  }, [deviceHidden, hiddenQuery.data, trips, yoursByCode])

  const fetchItems = useMemo(() => {
    const items: Array<{ code: string; memberId: string }> = []
    for (const trip of visibleTrips) {
      if (parseRoomKind(trip.kind ?? "TRIP") !== "HOUSEHOLD") continue
      const ownedRoom = yoursByCode.get(trip.code)
      if (ownedRoom && ownedRoom.balanceCents !== undefined) continue
      const memberId = ownedRoom?.memberId
      if (!memberId) continue
      items.push({ code: trip.code, memberId })
    }
    return items
  }, [visibleTrips, yoursByCode])

  const balancesQuery = useQuery(houseBalancesQueryOptions(fetchItems))

  const fetchedByCode = useMemo(() => {
    const map = new Map<string, HouseRowBalanceDto>()
    for (const row of balancesQuery.data?.items ?? []) {
      map.set(row.code, row)
    }
    return map
  }, [balancesQuery.data])

  if (visibleTrips.length === 0) return null

  return (
    <RoomListSection title="Recent" label="Recent bills, trips, and houses">
      {(editing) =>
        visibleTrips.map((trip, index) => {
          const kind = parseRoomKind(trip.kind ?? "TRIP")
          const ownedRoom = yoursByCode.get(trip.code)
          const fetched = fetchedByCode.get(trip.code)
          return (
            <RoomListRow
              key={trip.code}
              code={trip.code}
              name={trip.name}
              kind={kind}
              owned={ownedRoom?.owned ?? owned.has(trip.code)}
              eyebrow={index === 0 ? "Continue" : undefined}
              editing={editing}
              onChanged={onChanged}
              meta={
                kind === "HOUSEHOLD" ? (
                  <HouseRowBalance
                    balanceCents={
                      ownedRoom?.balanceCents ?? fetched?.balanceCents
                    }
                    currency={ownedRoom?.currency ?? fetched?.currency}
                  />
                ) : (
                  <RoomRowTime>
                    {formatRecentTripOpened(trip.updatedAt)}
                  </RoomRowTime>
                )
              }
            />
          )
        })
      }
    </RoomListSection>
  )
}
