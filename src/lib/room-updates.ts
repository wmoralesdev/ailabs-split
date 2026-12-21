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
  // A refetch in flight may belong to a later write than this response.
  const refetching = queryClient.isFetching({ queryKey }) > 0
  await queryClient.cancelQueries({ queryKey })
  queryClient.setQueryData(queryKey, room)
  if (refetching) void queryClient.invalidateQueries({ queryKey })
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

/** Take a deleted or hidden room off the Home lists before they refetch. */
export async function dropFromHomeLists(
  queryClient: QueryClient,
  code: string
): Promise<void> {
  const normalized = code.toUpperCase()
  await Promise.all(
    [homeKeys.rooms, homeKeys.settleLines].map(async (queryKey) => {
      await queryClient.cancelQueries({ queryKey })
      queryClient.setQueryData<Array<{ code: string }>>(queryKey, (rows) =>
        rows?.filter((row) => row.code.toUpperCase() !== normalized)
      )
    })
  )
  staleHomeLists(queryClient)
  void queryClient.invalidateQueries({ queryKey: homeKeys.hiddenCodes })
}

/**
 * Null out a deleted room so the cache cannot bring it back. Call it after
 * leaving the room's screen, which reads null as "Trip not found".
 */
export async function forgetRoom(
  queryClient: QueryClient,
  code: string
): Promise<void> {
  const queryKey = roomKeys.room(code)
  await queryClient.cancelQueries({ queryKey })
  queryClient.setQueryData(queryKey, null)
}
