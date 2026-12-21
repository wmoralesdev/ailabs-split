import { useEffect, useState } from "react"
import { Outlet, useNavigate } from "@tanstack/react-router"
import type { ReactNode } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"

import { HouseGate } from "@/components/house/house-gate"
import { RoomShell } from "@/components/room-shell"
import { markInstallEligible } from "@/lib/pwa-install"
import { RoomIdentityContext } from "@/lib/room-identity"
import { roomKeys, roomQueryOptions } from "@/lib/room-query"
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
  // The seat tied to this account; the server decides, never this device.
  const [memberId, setMemberId] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [claimAttempted, setClaimAttempted] = useState(false)

  const { data: room } = useQuery(roomQueryOptions(code, memberId))

  const invalidateRoom = () =>
    queryClient.invalidateQueries({ queryKey: roomKeys.room(code) })

  useEffect(() => {
    const viewerId = room?.house?.viewer.memberId
    if (!viewerId) return
    setMemberId(viewerId)
  }, [code, room?.house?.viewer.memberId])

  useEffect(() => {
    if (!room || !claimMemberId || claimAttempted) return
    if (room.house?.viewer.memberId) return
    setClaimAttempted(true)
    setPending(true)
    setError(null)
    void claimHousemate({ data: { code, memberId: claimMemberId } })
      .then(async (result) => {
        markInstallEligible()
        setMemberId(result.memberId)
        await invalidateRoom()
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
      const result = await claimHousemate({ data: { code, memberId: id } })
      markInstallEligible()
      setMemberId(result.memberId)
      await invalidateRoom()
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
      const result = await joinHouseAsHousemate({ data: { code } })
      markInstallEligible()
      setMemberId(result.memberId)
      await invalidateRoom()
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
      const result = await joinHouseAsGuest({ data: { code } })
      markInstallEligible()
      setMemberId(result.memberId)
      await invalidateRoom()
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
      const result = await claimHouseGuest({ data: { code, memberId: id } })
      markInstallEligible()
      setMemberId(result.memberId)
      await invalidateRoom()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not join")
    } finally {
      setPending(false)
    }
  }

  function switchIdentity() {
    setMemberId(null)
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
