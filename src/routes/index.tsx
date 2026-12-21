import { useEffect, useState } from "react"
import {
  Link,
  createFileRoute,
  redirect,
  useNavigate,
  useRouter,
} from "@tanstack/react-router"
import { useQueryClient } from "@tanstack/react-query"
import { HugeiconsIcon } from "@hugeicons/react"
import {
  ArrowRight01Icon,
  Key01Icon,
  Restaurant01Icon,
} from "@hugeicons/core-free-icons"

import { AccountButton } from "@/components/account-avatar"
import { AppPage, AppShell } from "@/components/app-shell"
import { OnboardingSplash } from "@/components/onboarding-splash"
import { PageShell } from "@/components/page-shell"
import { PullToRefresh } from "@/components/pull-to-refresh"
import { RecentTripsList } from "@/components/recent-trips-list"
import { SiteLogo } from "@/components/site-logo"
import { Fab } from "@/components/fab"
import { YourHouses } from "@/components/house/your-houses"
import { ToSettleCard } from "@/components/to-settle-card"
import { YourRoomsList } from "@/components/your-rooms-list"
import { forgetInvite, getPendingInvite } from "@/lib/pending-invite"
import { listRecentTrips } from "@/lib/recent-trips"
import { useOnlineStatus } from "@/lib/online-status"
import { householdRooms } from "@/lib/preferred-house"
import { roomKeys } from "@/lib/room-query"
import { parseNewSearch } from "@/lib/new-search"
import { useSignedInUserId } from "@/lib/use-auth-user"
import { isStandaloneDisplay } from "@/lib/pwa-install"
import {
  resolveMostRecentTripCode,
  getMostRecentTripCode,
} from "@/lib/resume-trip"
import { fetchSignedInDisplayName } from "@/server/auth"
import { getRoomByCode, listHiddenRoomCodes, listMyRooms } from "@/server/rooms"
import type { OwnedRoomDto } from "@/server/rooms"

/** Pending invite room, if it still exists; a dead one is forgotten. */
async function resolveInviteCode(code: string): Promise<string | null> {
  const room = await getRoomByCode({ data: { code } })
  if (!room) {
    forgetInvite(code)
    return null
  }
  return room.code
}

type HomeSearch = {
  stay?: boolean
}

export const Route = createFileRoute("/")({
  // Old links (`/?tab=join&code=…`, `/?kind=house`) start something: New.
  beforeLoad: ({ location }) => {
    const raw = location.search as Record<string, unknown>
    const forNew = parseNewSearch(raw)
    if (forNew.tab || forNew.code || forNew.kind) {
      throw redirect({ to: "/new", search: forNew, replace: true })
    }
  },
  loader: async ({
    context,
  }): Promise<{
    yours: OwnedRoomDto[]
    hiddenCodes: string[]
    displayName: string
  }> => {
    if (!context.userId) {
      return { yours: [], hiddenCodes: [], displayName: "" }
    }
    const [yours, hiddenCodes, displayName] = await Promise.all([
      listMyRooms(),
      listHiddenRoomCodes(),
      fetchSignedInDisplayName(),
    ])
    return { yours, hiddenCodes, displayName }
  },
  validateSearch: (search: Record<string, unknown>): HomeSearch => ({
    stay: search.stay === "1" || search.stay === true || search.stay === "true",
  }),
  component: HomePage,
})

function HomePage() {
  const navigate = useNavigate()
  const router = useRouter()
  const queryClient = useQueryClient()
  const online = useOnlineStatus()
  const { yours, hiddenCodes, displayName } = Route.useLoaderData()
  const [listsRevision, setListsRevision] = useState(0)
  const { stay } = Route.useSearch()
  const userId = useSignedInUserId()
  const [hasRecent, setHasRecent] = useState(true)
  const [resuming, setResuming] = useState(() => {
    if (typeof window === "undefined") return false
    if (stay) return false
    if (userId && getPendingInvite()) return true
    return isStandaloneDisplay() && Boolean(getMostRecentTripCode())
  })

  useEffect(() => {
    setHasRecent(listRecentTrips().length > 0)
  }, [listsRevision])

  useEffect(() => {
    if (stay) return
    // Signed in after opening an invite: finish the trip to that room.
    const invite = userId ? getPendingInvite() : null
    if (!invite && !isStandaloneDisplay()) return

    let cancelled = false

    void (invite ? resolveInviteCode(invite.code) : resolveMostRecentTripCode())
      .then((code) => {
        if (cancelled) return
        if (!code) {
          setResuming(false)
          return
        }
        void navigate({
          to: "/r/$code",
          params: { code },
          replace: true,
        })
      })
      .catch(() => {
        if (!cancelled) setResuming(false)
      })

    return () => {
      cancelled = true
    }
  }, [navigate, stay, userId])

  if (resuming) {
    return (
      <PageShell
        className="overflow-hidden"
        innerClassName="flex min-h-dvh flex-col items-center justify-center pb-12 pt-5"
      >
        <SiteLogo />
        <p className="mt-6 text-sm text-muted-foreground">Opening your trip…</p>
      </PageShell>
    )
  }

  if (!userId) return <OnboardingSplash />

  const empty = yours.length === 0 && !hasRecent

  async function refreshHome() {
    await Promise.all([
      router.invalidate(),
      queryClient.invalidateQueries({ queryKey: roomKeys.all }),
      queryClient.invalidateQueries({ queryKey: ["house-row-balances"] }),
    ])
    setListsRevision((n) => n + 1)
  }

  return (
    <AppShell
      trailing={<AccountButton />}
      fab={<Fab label="New" link={{ to: "/new", search: {} }} />}
    >
      <PullToRefresh disabled={!online} onRefresh={refreshHome}>
        <AppPage>
          <h1
            data-enter
            className="animate-rise mt-1 text-[12px] font-semibold tracking-[0.08em] text-muted-foreground uppercase"
          >
            {displayName ? `Hi, ${displayName}` : "Hi there"} 👋
          </h1>

          <div className="animate-rise-delay pb-6">
            {empty ? <EmptyHome /> : null}
            <ToSettleCard
              yours={yours}
              serverHiddenCodes={hiddenCodes}
              revision={listsRevision}
            />
            <YourHouses houses={householdRooms(yours)} />
            <YourRoomsList
              rooms={yours.filter((room) => room.kind !== "HOUSEHOLD")}
              onChanged={() => setListsRevision((n) => n + 1)}
            />
            <RecentTripsList
              ownedCodes={yours.map((room) => room.code)}
              yours={yours}
              serverHiddenCodes={hiddenCodes}
              onChanged={() => setListsRevision((n) => n + 1)}
            />
            <JoinRow />
          </div>
        </AppPage>
      </PullToRefresh>
    </AppShell>
  )
}

function EmptyHome() {
  return (
    <section className="mt-3 rounded-3xl bg-card px-4 pt-5 pb-4">
      <span className="flex size-11 items-center justify-center rounded-full bg-accent text-accent-foreground">
        <HugeiconsIcon icon={Restaurant01Icon} size={22} strokeWidth={1.8} />
      </span>
      <h2 className="mt-3 font-display text-[22px] leading-tight font-bold tracking-tight">
        Out for dinner?
      </h2>
      <p className="mt-0.5 text-[15px] text-muted-foreground">
        Scan the ticket, tap who had what. Trips and houses work the same way.
      </p>
      <Link to="/new" search={{}} className="split-cta mt-4 w-full">
        Start a bill
      </Link>
    </section>
  )
}

/** Joining is rarer than opening your own rooms, so it waits at the end. */
function JoinRow() {
  return (
    <ul className="group-list mt-8">
      <li>
        <Link
          to="/new"
          search={{ tab: "join" }}
          className="group-row-hit w-full"
        >
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-foreground">
            <HugeiconsIcon icon={Key01Icon} size={18} strokeWidth={1.8} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-medium">Have a code?</span>
            <span className="block text-[13px] text-muted-foreground">
              Join a bill, trip or house someone started
            </span>
          </span>
          <HugeiconsIcon
            icon={ArrowRight01Icon}
            size={16}
            strokeWidth={2}
            className="shrink-0 text-muted-foreground"
          />
        </Link>
      </li>
    </ul>
  )
}
