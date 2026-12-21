import type { QueryClient } from "@tanstack/react-query"

import { forgetRecentTrip, listRecentTrips } from "@/lib/recent-trips"
import { roomQueryOptions } from "@/lib/room-query"

/**
 * Ask for the room and keep it for the screen that opens next. Offline this
 * fails at once instead of waiting for the connection behind a splash.
 */
export function verifyRoom(queryClient: QueryClient, code: string) {
  return queryClient.fetchQuery({
    ...roomQueryOptions(code),
    networkMode: "always",
  })
}

/** Most recently opened trip code on this device, if any. */
export function getMostRecentTripCode(): string | null {
  return listRecentTrips()[0]?.code ?? null
}

/** Verify the most recent trip still exists; forget stale entries. */
export async function resolveMostRecentTripCode(
  queryClient: QueryClient
): Promise<string | null> {
  const code = getMostRecentTripCode()
  if (!code) return null

  const room = await verifyRoom(queryClient, code)
  if (!room) {
    forgetRecentTrip(code)
    return null
  }

  return code
}
