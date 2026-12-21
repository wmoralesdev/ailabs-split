import { useDeviceStore, useHiddenRoomCodes } from "@/stores/device-store"
import { normalizeCode } from "@/stores/device-data"

export { useHiddenRoomCodes }

/** Room codes this device has hidden from Recent. */
export function listHiddenRoomCodes(): string[] {
  return useDeviceStore.getState().hiddenRoomCodes.slice()
}

export function isRoomHidden(code: string): boolean {
  const normalized = normalizeCode(code)
  if (!normalized) return false
  return useDeviceStore.getState().hiddenRoomCodes.includes(normalized)
}

export function useIsRoomHidden(code: string): boolean {
  const normalized = normalizeCode(code)
  return useDeviceStore((state) =>
    normalized ? state.hiddenRoomCodes.includes(normalized) : false
  )
}

/** Guest identity: persist hide in localStorage, same as member/recent. */
export function hideRoomLocal(code: string): void {
  useDeviceStore.getState().hideRoomLocal(code)
}

/** Merge signed-in server hides into this device's list. */
export function mergeHiddenRoomCodes(codes: string[]): void {
  useDeviceStore.getState().mergeHiddenRoomCodes(codes)
}
