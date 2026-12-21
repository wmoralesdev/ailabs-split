import { useDeviceStore, useSiteNoticeAccepted } from "@/stores/device-store"

// Named without "cookie"/"consent": content blockers drop module URLs with
// those words, and in dev that kills hydration for the whole app.
export const COOKIE_CONSENT_KEY = "split:cookie-consent"
export const COOKIE_CONSENT_VALUE = "accepted"

export { useSiteNoticeAccepted }

export function isSiteNoticeAccepted(): boolean {
  return useDeviceStore.getState().cookieNoticeAccepted
}

export function acceptSiteNotice(): void {
  useDeviceStore.getState().acceptSiteNotice()
}
