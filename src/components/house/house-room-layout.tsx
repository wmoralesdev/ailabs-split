import { useEffect, useState } from "react"
import { Outlet, useNavigate } from "@tanstack/react-router"
import type { ReactNode } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"

import { HouseGate } from "@/components/house/house-gate"
import { RoomShell } from "@/components/room-shell"
import { markInstallEligible } from "@/lib/pwa-install"
import { RoomIdentityContext } from "@/lib/room-identity"
import { roomQueryOptions } from "@/lib/room-query"
import { applyRoom } from "@/lib/room-updates"
import { canAddCharge } from "@/lib/house-permissions"
import {
  claimHouseGuest,
  claimHousemate,
  joinHouseAsGuest,
  joinHouseAsHousemate,
} from "@/server/houses"

export function HouseRoomLayout({
  code,
  claimMemberId,
  createdSheet,
}: {
  code: string
  claimMemberId?: string
  createdSheet: ReactNode
}) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [claimAttempted, setClaimAttempted] = useState(false)

  const { data: room } = useQuery(roomQueryOptions(code))

  useEffect(() => {
    if (!room || !claimMemberId || claimAttempted) return
    if (room.house?.viewer.memberId) return
    setClaimAttempted(true)
    setPending(true)
    setError(null)
    void claimHousemate({ data: { code, memberId: claimMemberId } })
      .then(async ({ room: next }) => {
        markInstallEligible()
        await applyRoom(queryClient, next)
        await navigate({
          to: "/r/$code",
          params: { code },
          search: {},
          replace: true,
        })
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Could not claim")
      })
      .finally(() => setPending(false))
  }, [room, claimMemberId, claimAttempted, code, navigate])

  async function onClaimHousemate(id: string) {
    setError(null)
    setPending(true)
    try {
      const { room: next } = await claimHousemate({
        data: { code, memberId: id },
      })
      markInstallEligible()
      await applyRoom(queryClient, next)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not claim")
    } finally {
      setPending(false)
    }
  }

  async function onJoinHousemate() {
    setError(null)
    setPending(true)
    try {
      const { room: next } = await joinHouseAsHousemate({ data: { code } })
      markInstallEligible()
      await applyRoom(queryClient, next)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not join")
    } finally {
      setPending(false)
    }
  }

  async function onJoinGuest() {
    setError(null)
    setPending(true)
    try {
      const { room: next } = await joinHouseAsGuest({ data: { code } })
      markInstallEligible()
      await applyRoom(queryClient, next)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not join")
    } finally {
      setPending(false)
    }
  }

  async function onClaimGuest(id: string) {
    setError(null)
    setPending(true)
    try {
      const { room: next } = await claimHouseGuest({
        data: { code, memberId: id },
      })
      markInstallEligible()
      await applyRoom(queryClient, next)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not join")
    } finally {
      setPending(false)
    }
  }

  function switchIdentity() {
    setError(null)
  }

  if (!room) return <>{createdSheet}</>

  const viewerId = room.house?.viewer.memberId ?? null
  if (!viewerId) {
    return (
      <>
        <HouseGate
          room={room}
          pending={pending}
          error={error}
          onClaimHousemate={(id) => void onClaimHousemate(id)}
          onJoinHousemate={() => void onJoinHousemate()}
          onJoinGuest={() => void onJoinGuest()}
          onClaimGuest={(id) => void onClaimGuest(id)}
        />
        {createdSheet}
      </>
    )
  }

  return (
    <RoomIdentityContext.Provider
      value={{ memberId: viewerId, switchIdentity }}
    >
      <RoomShell
        room={{
          code: room.code,
          name: room.name,
          kind: "HOUSEHOLD",
          canAdd: canAddCharge(room.house?.viewer.role ?? "VISITOR"),
        }}
      >
        <Outlet />
      </RoomShell>
      {createdSheet}
    </RoomIdentityContext.Provider>
  )
}
