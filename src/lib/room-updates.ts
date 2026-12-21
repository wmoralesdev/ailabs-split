import type { QueryClient } from "@tanstack/react-query"

import { homeKeys } from "@/lib/home-keys"
import { roomKeys } from "@/lib/room-query"
import type { RoomDto } from "@/server/rooms"

/** Mark Home lists stale without waiting for them to refetch. */
export function staleHomeLists(queryClient: QueryClient): void {
  void queryClient.invalidateQueries({ queryKey: homeKeys.rooms })
  void queryClient.invalidateQueries({ queryKey: homeKeys.settleLines })
  void queryClient.invalidateQueries({ queryKey: homeKeys.houseBalances })
}

/** Write a mutation's RoomDto into its query so the screen does not refetch it. */
export async function applyRoom(
  queryClient: QueryClient,
  room: RoomDto
): Promise<void> {
  const queryKey = roomKeys.room(room.code)
  await queryClient.cancelQueries({ queryKey })
  queryClient.setQueryData(queryKey, room)
  staleHomeLists(queryClient)
}

/** Refetch the room; Home lists are marked stale and do not delay this. */
export async function refreshRoom(
  queryClient: QueryClient,
  code: string
): Promise<void> {
  staleHomeLists(queryClient)
  await queryClient.invalidateQueries({ queryKey: roomKeys.room(code) })
}

/**
 * Drop a deleted, left, or hidden room so cache cannot bring it back, and a
 * still-mounted observer cannot refetch it while navigating away.
 */
export async function forgetRoom(
  queryClient: QueryClient,
  code: string
): Promise<void> {
  const queryKey = roomKeys.room(code)
  await queryClient.cancelQueries({ queryKey })
  queryClient.setQueryData(queryKey, null)
  staleHomeLists(queryClient)
}
