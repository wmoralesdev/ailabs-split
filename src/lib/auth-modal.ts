import { safeRedirectPath } from "@/lib/auth-session"
import { useTabStore } from "@/stores/tab-store"
import { isBrowser } from "@/stores/safe-storage"

/**
 * Sign-in lives in a modal over the current screen, not on its own route.
 * Anything that needs an account calls `openAuthModal({ redirect })`; Clerk
 * navigates to `redirect` once the session exists, so the server loads the
 * authenticated route.
 */
export type AuthModalState = {
  open: boolean
  redirect: string
}

/** Survives the OAuth round trip (Google, GitHub) in this tab. */
const REDIRECT_KEY = "split:auth-redirect"

function currentPath(): string {
  if (!isBrowser()) return "/"
  return `${window.location.pathname}${window.location.search}`
}

function storeRedirect(redirect: string) {
  try {
    window.sessionStorage.setItem(REDIRECT_KEY, redirect)
  } catch {
    // Storage blocked: Clerk still carries the redirect through OAuth.
  }
}

/** Redirect saved before an OAuth hop, if this tab has one. */
export function storedAuthRedirect(): string | undefined {
  if (!isBrowser()) return undefined
  try {
    return safeRedirectPath(window.sessionStorage.getItem(REDIRECT_KEY))
  } catch {
    return undefined
  }
}

export function openAuthModal(options: { redirect?: string } = {}) {
  if (!isBrowser()) return
  const redirect =
    safeRedirectPath(options.redirect) ?? safeRedirectPath(currentPath()) ?? "/"
  storeRedirect(redirect)
  useTabStore.getState().openAuthModal(redirect)
}

export function closeAuthModal() {
  useTabStore.getState().closeAuthModal()
}

export function useAuthModal(): AuthModalState {
  return useTabStore((state) => state.authModal)
}
