import { useEffect, useRef, useState } from "react"
import {
  Link,
  Outlet,
  createFileRoute,
  redirect,
  useNavigate,
} from "@tanstack/react-router"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

import { CreateTripSuccessSheet } from "@/components/create-trip-success-sheet"
import { OnboardingSplash } from "@/components/onboarding-splash"
import { PageShell } from "@/components/page-shell"
import { RoomShell } from "@/components/room-shell"
import { Skeleton } from "@/components/ui/skeleton"
import { HouseRoomLayout } from "@/components/house/house-room-layout"
import { WhoAreYouGate } from "@/components/who-are-you-gate"
import { parseRoomKind } from "@/lib/room-kind"
import {
  forgetInvite,
  rememberInvite,
  rememberInviteToken,
  takeInviteToken,
} from "@/lib/pending-invite"
import { markInstallEligible } from "@/lib/pwa-install"
import { useSignedInUserId } from "@/lib/use-auth-user"
import { rememberRecentTrip } from "@/lib/recent-trips"
import { roomQueryOptions } from "@/lib/room-query"
import { applyRoom, refreshRoom } from "@/lib/room-updates"
import { RoomIdentityContext } from "@/lib/room-identity"
import { claimMemberById, joinRoom, releaseMySeat } from "@/server/rooms"
import { acceptInvite } from "@/server/invites"
import { getRoomInvitePreview } from "@/server/room-preview"

type RoomSearch = {
  created?: boolean
  claim?: string
  /** Email invite token: taking it ties the seat to the signed-in account. */
  invite?: string
}

export const Route = createFileRoute("/r/$code")({
  validateSearch: (search: Record<string, unknown>): RoomSearch => ({
    created:
      search.created === "1" ||
      search.created === true ||
      search.created === "true",
    claim:
      typeof search.claim === "string" && search.claim.trim()
        ? search.claim.trim()
        : undefined,
    invite:
      typeof search.invite === "string" && search.invite.trim()
        ? search.invite.trim()
        : undefined,
  }),
  beforeLoad: ({ context, params, location, search }) => {
    // Signed out, a deep link lands on the room's invite splash; the pages
    // inside need an account to load anything.
    if (context.userId) return
    const base = `/r/${params.code}`
    if (location.pathname.replace(/\/+$/, "") !== base) {
      throw redirect({ to: "/r/$code", params, search, replace: true })
    }
  },
  loader: async ({ params, context }) => {
    if (!context.userId) {
      const preview = await getRoomInvitePreview({
        data: { code: params.code },
      })
      if (!preview) throw new Error("Trip not found")
      return { preview }
    }
    const room = await context.queryClient.ensureQueryData(
      roomQueryOptions(params.code)
    )
    if (!room) {
      throw new Error("Trip not found")
    }
    return { preview: null }
  },
  component: RoomLayout,
  errorComponent: ({ error }) => {
    const offline =
      typeof navigator !== "undefined" && navigator.onLine === false
    return (
      <PageShell innerClassName="flex min-h-dvh flex-col justify-center">
        <h1 className="font-display text-3xl font-semibold">
          {offline ? "Unavailable offline" : "Trip not found"}
        </h1>
        <p className="mt-2 text-muted-foreground">
          {offline
            ? "Open this trip once while online so it can be cached on this device."
            : error instanceof Error
              ? error.message
              : "Could not load this trip"}
        </p>
        <Link
          to="/"
          search={{ stay: true }}
          className="mt-6 text-primary underline"
        >
          Back to Split
        </Link>
      </PageShell>
    )
  },
})

function RoomLoadingShell() {
  return (
    <RoomShell>
      <main className="page-gutter mx-auto w-full max-w-content pt-6">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="mt-3 h-6 w-28 rounded-full" />
        <Skeleton className="mt-6 h-20 w-full rounded-lg" />
        <Skeleton className="mt-8 h-5 w-24" />
        <div className="mt-3 space-y-2">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
        <Skeleton className="mt-8 h-5 w-24" />
        <div className="mt-3 space-y-2">
          <Skeleton className="h-16 w-full rounded-lg" />
          <Skeleton className="h-16 w-full rounded-lg" />
        </div>
      </main>
    </RoomShell>
  )
}

function RoomLayout() {
  const { code } = Route.useParams()
  const { preview } = Route.useLoaderData()
  const userId = useSignedInUserId()

  // No anonymous use: someone signed out sees what they were invited to and
  // signs in. The invite (and its email token) waits for them.
  if (!userId) return <SignedOutRoom code={code} preview={preview} />
  return <SignedInRoom code={code} />
}

function SignedOutRoom({
  code,
  preview,
}: {
  code: string
  preview: { code: string; name: string; kind: string } | null
}) {
  const { invite } = Route.useSearch()
  useEffect(() => {
    if (!preview) return
    rememberInvite({ code: preview.code, kind: parseRoomKind(preview.kind) })
    if (invite) rememberInviteToken(code, invite)
  }, [code, invite, preview])

  return (
    <OnboardingSplash
      invite={
        preview
          ? { code: preview.code, name: preview.name, kind: preview.kind }
          : { code, name: code, kind: "TRIP" }
      }
    />
  )
}

function SignedInRoom({ code }: { code: string }) {
  const { created, claim, invite } = Route.useSearch()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** A seat this account just let go of; stale cache must not re-pick it. */
  const [releasedSeat, setReleasedSeat] = useState<string | null>(null)
  const [showCreatedSheet, setShowCreatedSheet] = useState(Boolean(created))

  const { data: room, isFetched } = useQuery(roomQueryOptions(code))
  // The seat is the one tied to this account. Nothing on the device decides.
  const memberId =
    room?.members.find((member) => member.mine && member.id !== releasedSeat)
      ?.id ?? null

  function dismissCreatedSheet() {
    setShowCreatedSheet(false)
    void navigate({
      to: "/r/$code",
      params: { code },
      search: (prev) => ({ ...prev, created: undefined }),
      replace: true,
    })
  }

  const createdSheet =
    room && showCreatedSheet ? (
      <CreateTripSuccessSheet
        open={showCreatedSheet}
        code={room.code}
        name={room.name}
        kind={room.kind}
        onContinue={dismissCreatedSheet}
        onAddBill={() => {
          setShowCreatedSheet(false)
          void navigate({ to: "/r/$code/check", params: { code } })
        }}
      />
    ) : null

  useEffect(() => {
    if (!room) return
    // Signed in and here: the invite has done its job.
    forgetInvite(room.code)
    rememberRecentTrip({
      code: room.code,
      name: room.name,
      kind: room.kind,
    })
  }, [room?.code, room?.name, room?.kind])

  // Email invite link: take the seat it was sent for, also when the token
  // waited through signing in.
  const acceptedFor = useRef<string | null>(null)
  useEffect(() => {
    const token = invite ?? takeInviteToken(code)
    if (!token || acceptedFor.current === token) return
    acceptedFor.current = token
    void acceptInvite({ data: { token } })
      .then(async (result) => {
        forgetInvite(result.code)
        setReleasedSeat(null)
        await refreshRoom(queryClient, result.code)
      })
      .catch((err: unknown) => {
        toast.error(
          err instanceof Error ? err.message : "Could not open this invite"
        )
      })
      .finally(() => {
        if (invite) {
          void navigate({
            to: ".",
            search: (prev) => ({ ...prev, invite: undefined }),
            replace: true,
          })
        }
      })
  }, [code, invite])

  async function pickExisting(id: string) {
    setError(null)
    setPending(true)
    try {
      await claimMemberById({ data: { code, memberId: id } })
      markInstallEligible()
      setReleasedSeat(null)
      await refreshRoom(queryClient, code)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not claim member")
    } finally {
      setPending(false)
    }
  }

  async function joinAsNew() {
    setError(null)
    setPending(true)
    try {
      const { room: next } = await joinRoom({ data: { code } })
      markInstallEligible()
      setReleasedSeat(null)
      await applyRoom(queryClient, next)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not join")
    } finally {
      setPending(false)
    }
  }

  /** "That's not me": let go of this seat and pick again. */
  function switchIdentity() {
    if (!memberId) return
    setError(null)
    setReleasedSeat(memberId)
    void releaseMySeat({ data: { code, memberId } }).then(() =>
      refreshRoom(queryClient, code)
    )
  }

  if (!room) {
    if (isFetched) {
      return (
        <PageShell innerClassName="flex min-h-dvh flex-col justify-center">
          <h1 className="font-display text-3xl font-semibold">
            Trip not found
          </h1>
          <p className="mt-2 text-muted-foreground">Could not load this trip</p>
          <Link
            to="/"
            search={{ stay: true }}
            className="mt-6 text-primary underline"
          >
            Back to Split
          </Link>
        </PageShell>
      )
    }
    return (
      <>
        <RoomLoadingShell />
        {createdSheet}
      </>
    )
  }

  if (parseRoomKind(room.kind) === "HOUSEHOLD") {
    return (
      <HouseRoomLayout
        code={code}
        claimMemberId={claim}
        createdSheet={createdSheet}
      />
    )
  }

  if (!memberId) {
    return (
      <>
        <WhoAreYouGate
          roomName={room.name}
          roomCode={room.code}
          members={room.members}
          pending={pending}
          error={error}
          onPickExisting={(id) => void pickExisting(id)}
          onJoinAsNew={() => void joinAsNew()}
        />
        {createdSheet}
      </>
    )
  }

  return (
    <RoomIdentityContext.Provider value={{ memberId, switchIdentity }}>
      <RoomShell
        room={{
          code: room.code,
          name: room.name,
          kind: parseRoomKind(room.kind),
        }}
      >
        <Outlet />
      </RoomShell>
      {createdSheet}
    </RoomIdentityContext.Provider>
  )
}
