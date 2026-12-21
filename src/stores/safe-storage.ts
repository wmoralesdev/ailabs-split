/** Server-rendered modules are shared across requests: never write there. */
export function isBrowser(): boolean {
  return typeof window !== "undefined"
}

export const noopStorage = {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {},
}

export function localStorageKeys(): string[] {
  if (!isBrowser()) return []
  try {
    const keys: string[] = []
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i)
      if (key) keys.push(key)
    }
    return keys
  } catch {
    return []
  }
}

export function readLocal(key: string): string | null {
  if (!isBrowser()) return null
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

export function writeLocal(key: string, value: string): boolean {
  if (!isBrowser()) return false
  try {
    if (window.localStorage.getItem(key) === value) return true
    window.localStorage.setItem(key, value)
    return true
  } catch {
    return false
  }
}

export function removeLocal(key: string): void {
  if (!isBrowser()) return
  try {
    window.localStorage.removeItem(key)
  } catch {
    // Storage blocked.
  }
}
