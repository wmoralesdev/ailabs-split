import { isRoomKind } from "@/lib/room-kind"
import type { LandingKind } from "@/lib/landing-prefs"
import type { PendingInvite } from "@/lib/pending-invite"
import type { RecentTrip } from "@/lib/recent-trips"

export const DEVICE_STORAGE_KEY = "split:device"
export const DEVICE_STORE_VERSION = 1

export const MAX_RECENT = 10
export const MAX_HIDDEN = 100
export const INVITE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000
export const INSTALL_DISMISS_MS = 1000 * 60 * 60 * 24 * 14

export const LEGACY_RECENT_TRIPS_KEY = "split:recent-trips"
export const LEGACY_HIDDEN_ROOMS_KEY = "split:hidden-rooms"
export const LEGACY_LAST_KIND_KEY = "split:last-kind"
export const LEGACY_LAST_CURRENCY_KEY = "split:last-currency"
export const LEGACY_LAST_CURRENCY_PREFIX = "split:last-currency:"
export const LEGACY_PWA_DISMISSED_KEY = "split:pwa-install-dismissed"
export const LEGACY_PWA_ELIGIBLE_KEY = "split:pwa-install-eligible"
export const LEGACY_COOKIE_KEY = "split:cookie-consent"
export const LEGACY_COOKIE_VALUE = "accepted"
export const LEGACY_INVITE_KEY = "split:invite"
export const LEGACY_INVITE_TOKEN_PREFIX = "split:invite-token:"

export type InviteTokenEntry = {
  token: string
  at: number
}

export type DeviceData = {
  recentTrips: RecentTrip[]
  hiddenRoomCodes: string[]
  lastKind: LandingKind | null
  lastCurrency: string | null
  lastCurrencyByRoom: Record<string, string>
  installDismissedUntil: number | null
  installEligible: boolean
  cookieNoticeAccepted: boolean
  pendingInvite: PendingInvite | null
  inviteTokens: Record<string, InviteTokenEntry>
}

export const defaultDeviceData: DeviceData = {
  recentTrips: [],
  hiddenRoomCodes: [],
  lastKind: null,
  lastCurrency: null,
  lastCurrencyByRoom: {},
  installDismissedUntil: null,
  installEligible: false,
  cookieNoticeAccepted: false,
  pendingInvite: null,
  inviteTokens: {},
}

export function normalizeCode(code: string): string {
  return code.trim().toUpperCase()
}

export function uniqueHiddenCodes(codes: string[]): string[] {
  return Array.from(new Set(codes.map(normalizeCode).filter(Boolean))).slice(
    0,
    MAX_HIDDEN
  )
}

export function isRecentTrip(value: unknown): value is RecentTrip {
  if (typeof value !== "object" || value === null) return false
  const trip = value as Record<string, unknown>
  const kind = trip.kind
  return (
    typeof trip.code === "string" &&
    trip.code.length > 0 &&
    typeof trip.name === "string" &&
    typeof trip.updatedAt === "number" &&
    Number.isFinite(trip.updatedAt) &&
    (kind === undefined || isRoomKind(kind))
  )
}

export function parseRecentTrips(value: unknown): RecentTrip[] {
  if (!Array.isArray(value)) return []
  return value.filter(isRecentTrip).slice(0, MAX_RECENT)
}

export function parseHiddenCodes(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return uniqueHiddenCodes(
    value.filter(
      (entry): entry is string =>
        typeof entry === "string" && entry.trim().length > 0
    )
  )
}

export function parseLastKind(value: unknown): LandingKind | null {
  if (value === "TRIP" || value === "DINNER" || value === "HOUSEHOLD") {
    return value
  }
  return null
}

export function livePendingInvite(
  invite: PendingInvite | null,
  now = Date.now()
): PendingInvite | null {
  if (!invite) return null
  if (typeof invite.at !== "number" || now - invite.at > INVITE_MAX_AGE_MS) {
    return null
  }
  return invite
}

export function parsePendingInvite(
  value: unknown,
  now = Date.now()
): PendingInvite | null {
  if (typeof value !== "object" || value === null) return null
  const record = value as Record<string, unknown>
  if (typeof record.code !== "string" || !record.code) return null
  if (typeof record.at !== "number" || now - record.at > INVITE_MAX_AGE_MS) {
    return null
  }
  return {
    code: record.code.toUpperCase(),
    kind: isRoomKind(record.kind) ? record.kind : undefined,
    at: record.at,
  }
}

export function parseInviteTokenEntry(
  value: unknown,
  now = Date.now()
): InviteTokenEntry | null {
  if (typeof value !== "object" || value === null) return null
  const record = value as Record<string, unknown>
  if (typeof record.token !== "string") return null
  if (typeof record.at !== "number" || now - record.at > INVITE_MAX_AGE_MS) {
    return null
  }
  return { token: record.token, at: record.at }
}

export function parseLastCurrencyByRoom(
  value: unknown
): Record<string, string> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return {}
  }
  const out: Record<string, string> = {}
  for (const [code, currency] of Object.entries(
    value as Record<string, unknown>
  )) {
    const normalized = normalizeCode(code)
    if (!normalized || typeof currency !== "string") continue
    out[normalized] = currency
  }
  return out
}

export function parseInviteTokens(
  value: unknown,
  now = Date.now()
): Record<string, InviteTokenEntry> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return {}
  }
  const out: Record<string, InviteTokenEntry> = {}
  for (const [code, entry] of Object.entries(
    value as Record<string, unknown>
  )) {
    const normalized = normalizeCode(code)
    const parsed = parseInviteTokenEntry(entry, now)
    if (!normalized || !parsed) continue
    out[normalized] = parsed
  }
  return out
}

export function parseDismissedUntil(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value
  if (typeof value === "string") {
    const until = Number.parseInt(value, 10)
    if (Number.isFinite(until)) return until
  }
  return null
}

export function isDismissedUntil(
  until: number | null,
  now = Date.now()
): boolean {
  if (until === null) return false
  return now < until
}

export function visibleRecentTrips(state: DeviceData): RecentTrip[] {
  const hidden = new Set(state.hiddenRoomCodes)
  return state.recentTrips
    .filter((trip) => !hidden.has(trip.code.toUpperCase()))
    .slice()
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_RECENT)
}

export function sanitizeDeviceData(raw: unknown): DeviceData {
  if (typeof raw !== "object" || raw === null) return defaultDeviceData
  const value = raw as Record<string, unknown>
  return {
    recentTrips: parseRecentTrips(value.recentTrips),
    hiddenRoomCodes: parseHiddenCodes(value.hiddenRoomCodes),
    lastKind: parseLastKind(value.lastKind),
    lastCurrency:
      typeof value.lastCurrency === "string" ? value.lastCurrency : null,
    lastCurrencyByRoom: parseLastCurrencyByRoom(value.lastCurrencyByRoom),
    installDismissedUntil: parseDismissedUntil(value.installDismissedUntil),
    installEligible: value.installEligible === true,
    cookieNoticeAccepted: value.cookieNoticeAccepted === true,
    pendingInvite: parsePendingInvite(value.pendingInvite),
    inviteTokens: parseInviteTokens(value.inviteTokens),
  }
}

export function partializeDeviceData(state: DeviceData): DeviceData {
  return {
    recentTrips: state.recentTrips,
    hiddenRoomCodes: state.hiddenRoomCodes,
    lastKind: state.lastKind,
    lastCurrency: state.lastCurrency,
    lastCurrencyByRoom: state.lastCurrencyByRoom,
    installDismissedUntil: state.installDismissedUntil,
    installEligible: state.installEligible,
    cookieNoticeAccepted: state.cookieNoticeAccepted,
    pendingInvite: state.pendingInvite,
    inviteTokens: state.inviteTokens,
  }
}
