import { useHasPendingTicket, useTabStore } from "@/stores/tab-store"
import type { PendingTicket } from "@/stores/tab-store"

/**
 * A ticket photo picked on one screen and scanned on the check editor.
 * Kept in memory only: a File cannot survive a reload, and the photo is never stored.
 */

export { useHasPendingTicket }
export type { PendingTicket }

export function setPendingTicket(code: string, ticket: PendingTicket) {
  useTabStore.getState().setPendingTicket(code, ticket)
}

export function hasPendingTicket(code: string): boolean {
  return Boolean(useTabStore.getState().pendingTickets[code.toUpperCase()])
}

export function takePendingTicket(code: string): PendingTicket | null {
  return useTabStore.getState().takePendingTicket(code)
}
