import type { RoomKind } from "@/lib/room-kind"
import { useDeviceStore, usePendingInvite } from "@/stores/device-store"
import { isBrowser } from "@/stores/safe-storage"
import { livePendingInvite } from "@/stores/device-data"

/**
 * The room this device was invited to (opened from a `/r/CODE` link before
 * the visitor had a member there). Landing on `/` sends them back to it, so a
 * guest who wanders off — to sign in, to the home screen — returns to the
 * bill, trip or house they were asked to join.
 */
export type PendingInvite = {
  code: string
  kind?: RoomKind
  at: number
}

export { usePendingInvite }

export function getPendingInvite(now = Date.now()): PendingInvite | null {
  if (!isBrowser()) return null
  const stored = useDeviceStore.getState().pendingInvite
  const live = livePendingInvite(stored, now)
  if (stored && !live) useDeviceStore.getState().forgetInvite()
  return live
}

export function rememberInvite(input: { code: string; kind?: RoomKind }) {
  useDeviceStore.getState().rememberInvite(input)
}

/** Clear the invite; with a code, only when it points at that room. */
export function forgetInvite(code?: string) {
  useDeviceStore.getState().forgetInvite(code)
}

/** Keep an email invite token across sign-in, so the seat is taken after it. */
export function rememberInviteToken(code: string, token: string): void {
  useDeviceStore.getState().rememberInviteToken(code, token)
}

/** Read and clear the stored token for this room. */
export function takeInviteToken(code: string, now = Date.now()): string | null {
  return useDeviceStore.getState().takeInviteToken(code, now)
}
