import type { RoomKind } from "@/lib/room-kind"
import { useDeviceStore, useRecentTrips } from "@/stores/device-store"
import { visibleRecentTrips } from "@/stores/device-data"

export type RecentTrip = {
  code: string
  name: string
  updatedAt: number
  kind?: RoomKind
}

export { useRecentTrips }

/** Most-recent-first list of trips this device has opened. */
export function listRecentTrips(): RecentTrip[] {
  return visibleRecentTrips(useDeviceStore.getState())
}

/** Upsert by code (case-insensitive), bump to front, cap list size. */
export function rememberRecentTrip(input: {
  code: string
  name: string
  kind?: RoomKind
}): void {
  useDeviceStore.getState().rememberRecentTrip(input)
}

export function forgetRecentTrip(code: string): void {
  useDeviceStore.getState().forgetRecentTrip(code)
}

/** Short relative label for last opened (e.g. "Just now", "3d ago"). */
export function formatRecentTripOpened(
  updatedAt: number,
  now = Date.now()
): string {
  const diffMs = Math.max(0, now - updatedAt)
  const mins = Math.floor(diffMs / 60_000)
  if (mins < 1) return "Just now"
  if (mins < 60) return `${mins}m ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  if (days < 30) return `${days}d ago`
  return new Date(updatedAt).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  })
}
