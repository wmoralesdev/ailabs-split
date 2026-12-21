import { createAsyncStoragePersister } from "@tanstack/query-async-storage-persister"
import type { QueryClient } from "@tanstack/react-query"
import { persistQueryClient } from "@tanstack/react-query-persist-client"

import { ADD_EXPENSE_MUTATION_KEY } from "@/lib/add-expense-mutation"

const PERSIST_MAX_AGE_MS = 1000 * 60 * 60 * 24
const PERSIST_KEY = "split:rq-cache"
const CACHE_VERSION = "1"
const LEGACY_ROOM_CACHE_PREFIX = "split:room-cache:"

const PERSISTED_QUERY_ROOTS = new Set([
  "room",
  "my-rooms",
  "settle-lines",
  "display-name",
  "contacts",
])

function resumePaused(queryClient: QueryClient) {
  void queryClient.resumePausedMutations()
}

function persistBuster(userId: string): string {
  return `${CACHE_VERSION}:${userId}`
}

/** Drop the per-viewer localStorage copies that `room-cache.ts` used to write. */
export function clearLegacyRoomCaches(): void {
  if (typeof window === "undefined") return
  try {
    const toRemove: string[] = []
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i)
      if (key && key.startsWith(LEGACY_ROOM_CACHE_PREFIX)) toRemove.push(key)
    }
    for (const key of toRemove) window.localStorage.removeItem(key)
  } catch {
    // Quota / private mode — ignore
  }
}

let stopPersist: (() => void) | undefined

/**
 * Persist an allowlist of queries + paused addExpense mutations in localStorage.
 * Bound to the signed-in account via `buster`. Client-only.
 */
export function setupQueryPersist(
  queryClient: QueryClient,
  userId: string
): () => void {
  if (typeof window === "undefined") return () => undefined

  stopPersist?.()

  const persister = createAsyncStoragePersister({
    storage: window.localStorage,
    key: PERSIST_KEY,
  })

  const [unsubscribe, restorePromise] = persistQueryClient({
    queryClient,
    persister,
    maxAge: PERSIST_MAX_AGE_MS,
    buster: persistBuster(userId),
    dehydrateOptions: {
      shouldDehydrateQuery: (query) => {
        const root = query.queryKey[0]
        if (typeof root !== "string" || !PERSISTED_QUERY_ROOTS.has(root)) {
          return false
        }
        if (query.state.status !== "success") return false
        // A deleted room is a successful `null` and must not come back.
        if (root === "room" && query.state.data == null) return false
        return true
      },
      shouldDehydrateMutation: (mutation) =>
        mutation.options.mutationKey?.[0] === ADD_EXPENSE_MUTATION_KEY[0] &&
        mutation.state.isPaused,
    },
  })

  void restorePromise.then(() => {
    resumePaused(queryClient)
  })

  const onOnline = () => resumePaused(queryClient)
  const onVisibility = () => {
    if (document.visibilityState === "visible") {
      resumePaused(queryClient)
    }
  }
  const onPageShow = () => resumePaused(queryClient)

  window.addEventListener("online", onOnline)
  document.addEventListener("visibilitychange", onVisibility)
  window.addEventListener("pageshow", onPageShow)

  const stop = () => {
    unsubscribe()
    window.removeEventListener("online", onOnline)
    document.removeEventListener("visibilitychange", onVisibility)
    window.removeEventListener("pageshow", onPageShow)
    if (stopPersist === stop) stopPersist = undefined
  }
  stopPersist = stop
  return stop
}

/** Stop persisting and drop the saved cache. Call before Clerk sign-out. */
export function clearPersistedQueryClient(): void {
  stopPersist?.()
  stopPersist = undefined
  if (typeof window === "undefined") return
  try {
    window.localStorage.removeItem(PERSIST_KEY)
  } catch {
    // Quota / private mode — ignore
  }
}

export const QUERY_PERSIST_GC_TIME_MS = PERSIST_MAX_AGE_MS
