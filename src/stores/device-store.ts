import { create } from "zustand"
import { createJSONStorage, persist } from "zustand/middleware"
import { useShallow } from "zustand/react/shallow"

import { isRoomKind, parseRoomKind } from "@/lib/room-kind"
import type { LandingKind } from "@/lib/landing-prefs"
import type { PendingInvite } from "@/lib/pending-invite"
import type { RecentTrip } from "@/lib/recent-trips"
import type { RoomKind } from "@/lib/room-kind"
import {
  DEVICE_STORAGE_KEY,
  DEVICE_STORE_VERSION,
  INSTALL_DISMISS_MS,
  INVITE_MAX_AGE_MS,
  MAX_RECENT,
  defaultDeviceData,
  isDismissedUntil,
  livePendingInvite,
  normalizeCode,
  partializeDeviceData,
  sanitizeDeviceData,
  uniqueHiddenCodes,
  visibleRecentTrips,
} from "@/stores/device-data"
import type { DeviceData } from "@/stores/device-data"
import {
  readDeviceStorageItem,
  removeDeviceStorageItem,
  writeDeviceStorageItem,
} from "@/stores/legacy-device"
import { isBrowser, noopStorage } from "@/stores/safe-storage"

type DeviceActions = {
  rememberRecentTrip: (input: {
    code: string
    name: string
    kind?: RoomKind
  }) => void
  forgetRecentTrip: (code: string) => void
  hideRoomLocal: (code: string) => void
  mergeHiddenRoomCodes: (codes: string[]) => void
  rememberKind: (kind: LandingKind) => void
  rememberCurrency: (currency: string) => void
  rememberLastCurrency: (roomCode: string, currency: string) => void
  dismissInstallPrompt: () => void
  markInstallEligible: () => void
  acceptSiteNotice: () => void
  rememberInvite: (input: { code: string; kind?: RoomKind }) => void
  forgetInvite: (code?: string) => void
  rememberInviteToken: (code: string, token: string) => void
  takeInviteToken: (code: string, now?: number) => string | null
}

export type DeviceStore = DeviceData & DeviceActions

function deviceStorage() {
  if (!isBrowser()) return noopStorage
  return {
    getItem: () => readDeviceStorageItem(),
    setItem: (_name: string, value: string) => {
      writeDeviceStorageItem(value)
    },
    removeItem: () => {
      removeDeviceStorageItem()
    },
  }
}

export const useDeviceStore = create<DeviceStore>()(
  persist<DeviceStore, [], [], DeviceData>(
    (set, get) => ({
      ...defaultDeviceData,

      rememberRecentTrip: (input) => {
        if (!isBrowser()) return
        const code = normalizeCode(input.code)
        const name = input.name.trim()
        if (!code || !name) return
        if (get().hiddenRoomCodes.includes(code)) return
        const next: RecentTrip = {
          code,
          name,
          updatedAt: Date.now(),
          kind: parseRoomKind(input.kind ?? "TRIP"),
        }
        set({
          recentTrips: [
            next,
            ...get().recentTrips.filter(
              (trip) => trip.code.toUpperCase() !== code
            ),
          ].slice(0, MAX_RECENT),
        })
      },

      forgetRecentTrip: (code) => {
        if (!isBrowser()) return
        const normalized = normalizeCode(code)
        set({
          recentTrips: get().recentTrips.filter(
            (trip) => trip.code.toUpperCase() !== normalized
          ),
        })
      },

      hideRoomLocal: (code) => {
        if (!isBrowser()) return
        const normalized = normalizeCode(code)
        if (!normalized) return
        set({
          hiddenRoomCodes: uniqueHiddenCodes([
            normalized,
            ...get().hiddenRoomCodes,
          ]),
        })
      },

      mergeHiddenRoomCodes: (codes) => {
        if (!isBrowser()) return
        const known = get().hiddenRoomCodes
        const extra = codes.map(normalizeCode).filter(Boolean)
        // Called from effects: nothing new means no update to subscribers.
        if (extra.every((code) => known.includes(code))) return
        set({
          hiddenRoomCodes: uniqueHiddenCodes([...extra, ...known]),
        })
      },

      rememberKind: (kind) => {
        if (!isBrowser()) return
        set({ lastKind: kind })
      },

      rememberCurrency: (currency) => {
        if (!isBrowser()) return
        set({ lastCurrency: currency })
      },

      rememberLastCurrency: (roomCode, currency) => {
        if (!isBrowser()) return
        const code = normalizeCode(roomCode)
        if (!code) return
        set({
          lastCurrencyByRoom: {
            ...get().lastCurrencyByRoom,
            [code]: currency,
          },
        })
      },

      dismissInstallPrompt: () => {
        if (!isBrowser()) return
        set({ installDismissedUntil: Date.now() + INSTALL_DISMISS_MS })
      },

      markInstallEligible: () => {
        if (!isBrowser()) return
        set({ installEligible: true })
      },

      acceptSiteNotice: () => {
        if (!isBrowser()) return
        set({ cookieNoticeAccepted: true })
      },

      rememberInvite: (input) => {
        if (!isBrowser()) return
        set({
          pendingInvite: {
            code: input.code.toUpperCase(),
            kind: isRoomKind(input.kind) ? input.kind : undefined,
            at: Date.now(),
          },
        })
      },

      forgetInvite: (code) => {
        if (!isBrowser()) return
        if (code) {
          const current = livePendingInvite(get().pendingInvite)
          if (current && current.code !== code.toUpperCase()) return
        }
        set({ pendingInvite: null })
      },

      rememberInviteToken: (code, token) => {
        if (!isBrowser()) return
        const normalized = normalizeCode(code)
        if (!normalized) return
        set({
          inviteTokens: {
            ...get().inviteTokens,
            [normalized]: { token, at: Date.now() },
          },
        })
      },

      takeInviteToken: (code, now = Date.now()) => {
        if (!isBrowser()) return null
        const key = normalizeCode(code)
        const tokens = get().inviteTokens
        if (!(key in tokens)) return null
        const entry = tokens[key]
        const rest = { ...tokens }
        delete rest[key]
        set({ inviteTokens: rest })
        if (now - entry.at > INVITE_MAX_AGE_MS) return null
        return entry.token
      },
    }),
    {
      name: DEVICE_STORAGE_KEY,
      version: DEVICE_STORE_VERSION,
      storage: createJSONStorage(deviceStorage),
      partialize: partializeDeviceData,
      merge: (persisted, current) => ({
        ...current,
        ...sanitizeDeviceData(persisted),
      }),
    }
  )
)

if (isBrowser()) {
  window.addEventListener("storage", (event) => {
    if (event.key !== DEVICE_STORAGE_KEY) return
    void useDeviceStore.persist.rehydrate()
  })
}

export function useRecentTrips(): RecentTrip[] {
  return useDeviceStore(useShallow(visibleRecentTrips))
}

export function useHiddenRoomCodes(): string[] {
  return useDeviceStore((state) => state.hiddenRoomCodes)
}

export function useLastKind(): LandingKind | null {
  return useDeviceStore((state) => state.lastKind)
}

export function useLastCurrency(): string | null {
  return useDeviceStore((state) => state.lastCurrency)
}

export function useLastCurrencyForRoom(roomCode: string): string | null {
  const code = roomCode.toUpperCase()
  return useDeviceStore((state) => state.lastCurrencyByRoom[code] ?? null)
}

export function useInstallEligible(): boolean {
  return useDeviceStore((state) => state.installEligible)
}

export function useInstallDismissed(): boolean {
  return useDeviceStore((state) =>
    isDismissedUntil(state.installDismissedUntil)
  )
}

export function useSiteNoticeAccepted(): boolean {
  return useDeviceStore((state) => state.cookieNoticeAccepted)
}

export function usePendingInvite(): PendingInvite | null {
  return useDeviceStore((state) => livePendingInvite(state.pendingInvite))
}
