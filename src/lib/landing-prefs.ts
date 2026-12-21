import type { RoomKind } from "@/lib/room-kind"
import {
  useDeviceStore,
  useLastCurrency,
  useLastKind,
} from "@/stores/device-store"

export type { RoomKind }
export type LandingKind = RoomKind

export { useLastKind, useLastCurrency }

export function getLastKind(): LandingKind | null {
  return useDeviceStore.getState().lastKind
}

export function rememberKind(kind: LandingKind) {
  useDeviceStore.getState().rememberKind(kind)
}

export function getLastCurrency(): string | null {
  return useDeviceStore.getState().lastCurrency
}

export function rememberCurrency(currency: string) {
  useDeviceStore.getState().rememberCurrency(currency)
}

const DEFAULT_DINNER_NAME =
  /^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday) (breakfast|lunch|dinner)$/

export function defaultDinnerName(now = new Date()): string {
  const day = now.toLocaleDateString("en-US", { weekday: "long" })
  const hour = now.getHours()
  const meal = hour < 11 ? "breakfast" : hour < 16 ? "lunch" : "dinner"
  return `${day} ${meal}`
}

/** Fallback meal-of-day titles; OCR merchant can replace these as the bill name. */
export function isDefaultDinnerName(name: string): boolean {
  return DEFAULT_DINNER_NAME.test(name.trim())
}

/** Split typed text on commas/newlines and merge into `existing`, case-insensitively. */
export function mergeNames(existing: string[], raw: string): string[] {
  const next = [...existing]
  for (const part of raw.split(/[\n,]/)) {
    const name = part.trim()
    if (!name) continue
    if (next.some((entry) => entry.toLowerCase() === name.toLowerCase())) {
      continue
    }
    next.push(name)
  }
  return next
}
