import { queryOptions } from "@tanstack/react-query"
import type { QueryClient } from "@tanstack/react-query"

import { homeKeys } from "@/lib/home-keys"
import { staleHomeLists } from "@/lib/room-updates"
import { fetchSignedInDisplayName } from "@/server/auth"
import { getHouseRowBalances } from "@/server/houses"
import {
  linkMySeats,
  listHiddenRoomCodes,
  listMyRooms,
  listMySettleLines,
} from "@/server/rooms"

/** Lists can be a few seconds stale; coming back still paints from cache. */
const LIST_STALE_TIME_MS = 20_000
/** Saved on the device, so a name changed elsewhere still has to arrive. */
const DISPLAY_NAME_STALE_TIME_MS = 60 * 60_000

export const myRoomsQueryOptions = queryOptions({
  queryKey: homeKeys.rooms,
  queryFn: () => listMyRooms(),
  staleTime: LIST_STALE_TIME_MS,
})

export const settleLinesQueryOptions = queryOptions({
  queryKey: homeKeys.settleLines,
  queryFn: () => listMySettleLines(),
  staleTime: LIST_STALE_TIME_MS,
})

export const hiddenCodesQueryOptions = queryOptions({
  queryKey: homeKeys.hiddenCodes,
  queryFn: () => listHiddenRoomCodes(),
  staleTime: LIST_STALE_TIME_MS,
})

export const displayNameQueryOptions = queryOptions({
  queryKey: homeKeys.displayName,
  queryFn: () => fetchSignedInDisplayName(),
  staleTime: DISPLAY_NAME_STALE_TIME_MS,
})

export function houseBalancesQueryOptions(
  items: ReadonlyArray<{ code: string; memberId: string }>
) {
  return queryOptions({
    queryKey: [...homeKeys.houseBalances, items] as const,
    queryFn: () => getHouseRowBalances({ data: { items: [...items] } }),
    staleTime: LIST_STALE_TIME_MS,
    enabled: items.length > 0,
  })
}

/**
 * Cached lists come back immediately; a stale copy refreshes behind. What to
 * settle and account-wide hides load on their own, so Home never waits for them.
 */
export async function ensureHomeListQueries(
  queryClient: QueryClient
): Promise<void> {
  void queryClient.prefetchQuery(settleLinesQueryOptions)
  void queryClient.prefetchQuery(hiddenCodesQueryOptions)
  await Promise.all([
    queryClient.ensureQueryData({
      ...myRoomsQueryOptions,
      revalidateIfStale: true,
    }),
    queryClient.ensureQueryData({
      ...displayNameQueryOptions,
      revalidateIfStale: true,
    }),
  ])
}

const linkedSeatsThisSession = new Set<string>()
const linkingSeats = new Map<string, Promise<void>>()

/**
 * Claim pending invite seats once per app session and account. Home calls this
 * after paint so listMyRooms can stay cheap. Failures stay silent and retry
 * the next time Home mounts.
 */
export function linkMySeatsOnce(
  queryClient: QueryClient,
  userId: string
): void {
  if (linkedSeatsThisSession.has(userId)) return
  if (linkingSeats.has(userId)) return

  const run = linkMySeats()
    .then((result) => {
      linkedSeatsThisSession.add(userId)
      if (result.linked > 0) staleHomeLists(queryClient)
    })
    .catch(() => {
      // Next visit to Home tries again.
    })
    .finally(() => {
      linkingSeats.delete(userId)
    })

  linkingSeats.set(userId, run)
}
