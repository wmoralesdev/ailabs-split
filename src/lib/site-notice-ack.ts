import { useDeviceStore, useSiteNoticeAccepted } from "@/stores/device-store"

// Named without "cookie"/"consent": content blockers drop module URLs with
// those words, and in dev that kills hydration for the whole app.
export { useSiteNoticeAccepted }

export function acceptSiteNotice(): void {
  useDeviceStore.getState().acceptSiteNotice()
}
