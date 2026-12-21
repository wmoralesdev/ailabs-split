import { queryOptions } from "@tanstack/react-query"
import type { QueryClient } from "@tanstack/react-query"

import { fetchAuthState } from "@/server/auth"

/** Same text as `src/server/signed-in.ts`; kept here so the client never imports server middleware. */
export const SIGN_IN_REQUIRED = "Sign in to use Split"

export const authQueryKey = ["auth"] as const

export type AuthState = { userId: string | null }

export const authQueryOptions = queryOptions({
  queryKey: authQueryKey,
  queryFn: (): Promise<AuthState> => fetchAuthState(),
  staleTime: Infinity,
  gcTime: Infinity,
  retry: false,
})

/**
 * Who is signed in, for the root `beforeLoad`. A known account is answered
 * from memory, so moving between tabs never waits for the server. Signed out
 * is asked again each time: the person may have signed in elsewhere.
 */
export async function resolveAuth(
  queryClient: QueryClient
): Promise<AuthState> {
  const cached = queryClient.getQueryData<AuthState>(authQueryKey)
  if (cached?.userId) return cached
  return queryClient.fetchQuery({ ...authQueryOptions, staleTime: 0 })
}

export function isSignInRequiredError(error: unknown): boolean {
  if (error instanceof Error) return error.message === SIGN_IN_REQUIRED
  if (typeof error === "object" && error !== null && "message" in error) {
    return error.message === SIGN_IN_REQUIRED
  }
  return false
}

type RouterLike = { invalidate: () => Promise<unknown> }

let authRecheck: Promise<void> | null = null

/**
 * One SIGN_IN_REQUIRED can be a stale Clerk cookie. Recheck auth once; only
 * invalidate the router if the person is now signed out. Never loop.
 */
export async function recheckAuthAfterSignInRequired(
  queryClient: QueryClient,
  router: RouterLike,
  error: unknown
): Promise<void> {
  if (typeof window === "undefined") return
  if (!isSignInRequiredError(error)) return

  const cached = queryClient.getQueryData<AuthState>(authQueryKey)
  if (cached && cached.userId == null) return

  if (authRecheck) {
    await authRecheck
    return
  }

  authRecheck = (async () => {
    const previous = queryClient.getQueryData<AuthState>(authQueryKey)
    try {
      const next = await queryClient.fetchQuery({
        ...authQueryOptions,
        staleTime: 0,
      })
      if (previous?.userId && next.userId == null) {
        await router.invalidate()
      }
    } catch {
      // Network down: keep the known value.
    }
  })().finally(() => {
    authRecheck = null
  })

  await authRecheck
}

/** Wrap cache onError after the SSR integration so its redirect handler is preserved. */
export function attachSignInRequiredHandler(
  queryClient: QueryClient,
  router: RouterLike
): void {
  const queryCache = queryClient.getQueryCache()
  const mutationCache = queryClient.getMutationCache()
  const queryOnError = queryCache.config.onError
  const mutationOnError = mutationCache.config.onError

  queryCache.config.onError = (error, query, ...rest) => {
    if (query.queryKey[0] !== authQueryKey[0]) {
      void recheckAuthAfterSignInRequired(queryClient, router, error)
    }
    return queryOnError?.(error, query, ...rest)
  }
  mutationCache.config.onError = (error, ...rest) => {
    void recheckAuthAfterSignInRequired(queryClient, router, error)
    return mutationOnError?.(error, ...rest)
  }
}
