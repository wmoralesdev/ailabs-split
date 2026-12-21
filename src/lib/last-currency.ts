import { useDeviceStore, useLastCurrencyForRoom } from "@/stores/device-store"
import { LEGACY_LAST_CURRENCY_PREFIX } from "@/stores/device-data"

export { useLastCurrencyForRoom }

export function lastCurrencyStorageKey(roomCode: string): string {
  return `${LEGACY_LAST_CURRENCY_PREFIX}${roomCode.toUpperCase()}`
}

export function rememberLastCurrency(roomCode: string, currency: string): void {
  useDeviceStore.getState().rememberLastCurrency(roomCode, currency)
}

export function recallLastCurrency(roomCode: string): string | null {
  return (
    useDeviceStore.getState().lastCurrencyByRoom[roomCode.toUpperCase()] ?? null
  )
}

/** Last picked currency for this trip if still allowed; otherwise base. */
export function resolveLastCurrency(
  roomCode: string,
  allowedCurrencies: string[],
  baseCurrency: string
): string {
  const last = recallLastCurrency(roomCode)
  if (last && allowedCurrencies.includes(last)) return last
  return baseCurrency
}
