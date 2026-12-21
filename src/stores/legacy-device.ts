import {
  DEVICE_STORAGE_KEY,
  DEVICE_STORE_VERSION,
  LEGACY_COOKIE_KEY,
  LEGACY_COOKIE_VALUE,
  LEGACY_HIDDEN_ROOMS_KEY,
  LEGACY_INVITE_KEY,
  LEGACY_INVITE_TOKEN_PREFIX,
  LEGACY_LAST_CURRENCY_KEY,
  LEGACY_LAST_CURRENCY_PREFIX,
  LEGACY_LAST_KIND_KEY,
  LEGACY_PWA_DISMISSED_KEY,
  LEGACY_PWA_ELIGIBLE_KEY,
  LEGACY_RECENT_TRIPS_KEY,
  normalizeCode,
  parseHiddenCodes,
  parseInviteTokenEntry,
  parseLastKind,
  parsePendingInvite,
  parseRecentTrips,
} from "@/stores/device-data"
import type { DeviceData } from "@/stores/device-data"
import {
  isBrowser,
  localStorageKeys,
  readLocal,
  removeLocal,
  writeLocal,
} from "@/stores/safe-storage"

function isLegacyDeviceKey(key: string): boolean {
  if (key === LEGACY_RECENT_TRIPS_KEY) return true
  if (key === LEGACY_HIDDEN_ROOMS_KEY) return true
  if (key === LEGACY_LAST_KIND_KEY) return true
  if (key === LEGACY_LAST_CURRENCY_KEY) return true
  if (key.startsWith(LEGACY_LAST_CURRENCY_PREFIX)) return true
  if (key === LEGACY_PWA_DISMISSED_KEY) return true
  if (key === LEGACY_PWA_ELIGIBLE_KEY) return true
  if (key === LEGACY_COOKIE_KEY) return true
  if (key === LEGACY_INVITE_KEY) return true
  if (key.startsWith(LEGACY_INVITE_TOKEN_PREFIX)) return true
  return false
}

function parseJson(raw: string | null): unknown {
  if (!raw) return null
  try {
    return JSON.parse(raw) as unknown
  } catch {
    return null
  }
}

function collectLegacyKeys(keys: string[]): string[] {
  return keys.filter(isLegacyDeviceKey)
}

function readLegacyDeviceData(keys: string[], now: number): DeviceData {
  const lastCurrencyByRoom: DeviceData["lastCurrencyByRoom"] = {}
  const inviteTokens: DeviceData["inviteTokens"] = {}

  for (const key of keys) {
    if (key.startsWith(LEGACY_LAST_CURRENCY_PREFIX)) {
      const code = normalizeCode(key.slice(LEGACY_LAST_CURRENCY_PREFIX.length))
      const value = readLocal(key)
      if (code && value != null) lastCurrencyByRoom[code] = value
      continue
    }
    if (key.startsWith(LEGACY_INVITE_TOKEN_PREFIX)) {
      const code = normalizeCode(key.slice(LEGACY_INVITE_TOKEN_PREFIX.length))
      const parsed = parseInviteTokenEntry(parseJson(readLocal(key)), now)
      if (code && parsed) inviteTokens[code] = parsed
    }
  }

  const dismissedRaw = readLocal(LEGACY_PWA_DISMISSED_KEY)
  const dismissedUntil = dismissedRaw
    ? Number.parseInt(dismissedRaw, 10)
    : Number.NaN

  return {
    recentTrips: parseRecentTrips(
      parseJson(readLocal(LEGACY_RECENT_TRIPS_KEY))
    ),
    hiddenRoomCodes: parseHiddenCodes(
      parseJson(readLocal(LEGACY_HIDDEN_ROOMS_KEY))
    ),
    lastKind: parseLastKind(readLocal(LEGACY_LAST_KIND_KEY)),
    lastCurrency: readLocal(LEGACY_LAST_CURRENCY_KEY),
    lastCurrencyByRoom,
    installDismissedUntil: Number.isFinite(dismissedUntil)
      ? dismissedUntil
      : null,
    installEligible: readLocal(LEGACY_PWA_ELIGIBLE_KEY) === "1",
    cookieNoticeAccepted: readLocal(LEGACY_COOKIE_KEY) === LEGACY_COOKIE_VALUE,
    pendingInvite: parsePendingInvite(
      parseJson(readLocal(LEGACY_INVITE_KEY)),
      now
    ),
    inviteTokens,
  }
}

export function removeLegacyDeviceKeys(): void {
  for (const key of collectLegacyKeys(localStorageKeys())) {
    removeLocal(key)
  }
}

/** Read `split:device`, or import legacy keys once and persist the new blob. */
export function readDeviceStorageItem(): string | null {
  if (!isBrowser()) return null
  const existing = readLocal(DEVICE_STORAGE_KEY)
  if (existing != null) return existing

  const keys = collectLegacyKeys(localStorageKeys())
  if (keys.length === 0) return null

  const payload = JSON.stringify({
    state: readLegacyDeviceData(keys, Date.now()),
    version: DEVICE_STORE_VERSION,
  })
  if (!writeLocal(DEVICE_STORAGE_KEY, payload)) return payload
  removeLegacyDeviceKeys()
  return payload
}

export function writeDeviceStorageItem(value: string): void {
  if (!writeLocal(DEVICE_STORAGE_KEY, value)) return
  removeLegacyDeviceKeys()
}

export function removeDeviceStorageItem(): void {
  removeLocal(DEVICE_STORAGE_KEY)
}
