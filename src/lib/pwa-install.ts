import {
  useDeviceStore,
  useInstallDismissed,
  useInstallEligible,
} from "@/stores/device-store"
import { isBrowser } from "@/stores/safe-storage"
import { isDismissedUntil } from "@/stores/device-data"

export type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>
}

export { useInstallEligible, useInstallDismissed }

export function isStandaloneDisplay(): boolean {
  if (typeof window === "undefined") return true
  const media = window.matchMedia("(display-mode: standalone)").matches
  const iosStandalone =
    "standalone" in window.navigator &&
    Boolean(
      (window.navigator as Navigator & { standalone?: boolean }).standalone
    )
  return media || iosStandalone
}

export function isIosDevice(): boolean {
  if (typeof navigator === "undefined") return false
  const ua = navigator.userAgent
  const iOS = /iPad|iPhone|iPod/.test(ua)
  const iPadOs =
    navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1
  return iOS || iPadOs
}

export function isInstallDismissed(): boolean {
  if (!isBrowser()) return true
  return isDismissedUntil(useDeviceStore.getState().installDismissedUntil)
}

export function dismissInstallPrompt(): void {
  useDeviceStore.getState().dismissInstallPrompt()
}

/** Call after first successful create or join so the install banner can appear. */
export function markInstallEligible(): void {
  useDeviceStore.getState().markInstallEligible()
}

export function isInstallEligible(): boolean {
  if (!isBrowser()) return false
  return useDeviceStore.getState().installEligible
}
