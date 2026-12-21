import { HugeiconsIcon } from "@hugeicons/react"
import { ArrowRight01Icon } from "@hugeicons/core-free-icons"

import { PageShell } from "@/components/page-shell"
import { SiteLogo } from "@/components/site-logo"
import { Button } from "@/components/ui/button"
import type { HouseMemberDto } from "@/lib/house-types"
import type { RoomDto } from "@/server/rooms"

type HouseGateProps = {
  room: RoomDto
  pending: boolean
  error: string | null
  onClaimHousemate: (memberId: string) => void
  /** A new housemate seat with the account's name. */
  onJoinHousemate: () => void
  /** A new guest seat with the account's name. */
  onJoinGuest: () => void
  onClaimGuest: (memberId: string) => void
}

export function HouseGate({
  room,
  pending,
  error,
  onClaimHousemate,
  onJoinHousemate,
  onJoinGuest,
  onClaimGuest,
}: HouseGateProps) {
  const members = room.house?.members ?? []
  // Seats tied to another account are theirs; only open ones can be taken.
  const housemates = members.filter(
    (member) => !member.isGuest && !member.claimed
  )
  const guests = members.filter((member) => member.isGuest && !member.claimed)
  const listed = housemates.length > 0 || guests.length > 0

  return (
    <PageShell
      className="overflow-hidden"
      innerClassName="flex min-h-dvh flex-col pt-3 pb-10"
    >
      <SiteLogo />
      <h1 className="mt-5 font-display text-[34px] leading-tight font-bold tracking-tight">
        Join this house
      </h1>
      <p className="mt-1 text-[15px] leading-snug text-muted-foreground">
        You&rsquo;re in{" "}
        <span className="font-medium text-foreground">{room.name}</span> (
        <span className="font-display tracking-widest">{room.code}</span>).
        {listed ? " Pick your name if someone already added you." : null}
      </p>

      <div className="mt-6 flex flex-col gap-5">
        <SeatList
          label="I live here"
          members={housemates}
          pending={pending}
          onPick={onClaimHousemate}
        />
        <SeatList
          label="I'm a guest"
          members={guests}
          pending={pending}
          onPick={onClaimGuest}
        />

        {listed ? (
          <button
            type="button"
            className="text-action self-center text-[15px] disabled:opacity-50"
            disabled={pending}
            onClick={onJoinHousemate}
          >
            I&rsquo;m not on the list
          </button>
        ) : (
          <Button
            type="button"
            className="cta-lg"
            disabled={pending}
            onClick={onJoinHousemate}
          >
            {pending ? "Joining…" : "Join as a housemate"}
          </Button>
        )}

        <div className="flex flex-col items-center gap-1">
          <button
            type="button"
            className="text-action text-[15px] disabled:opacity-50"
            disabled={pending}
            onClick={onJoinGuest}
          >
            Join as a guest
          </button>
          <p className="text-center text-[13px] leading-snug text-muted-foreground">
            Guests see the house and mark what they paid.
          </p>
        </div>

        {error ? (
          <p className="text-[13px] text-destructive" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </PageShell>
  )
}

function SeatList({
  label,
  members,
  pending,
  onPick,
}: {
  label: string
  members: HouseMemberDto[]
  pending: boolean
  onPick: (memberId: string) => void
}) {
  if (members.length === 0) return null
  return (
    <div>
      <p className="group-label">{label}</p>
      <ul className="group-list">
        {members.map((member) => (
          <li key={member.id}>
            <button
              type="button"
              disabled={pending}
              onClick={() => onPick(member.id)}
              className="group-row-hit w-full text-left disabled:opacity-50"
            >
              <span className="flex-1 text-[15px] font-medium">
                {member.name}
              </span>
              <span className="text-[13px] text-muted-foreground">
                This is me
              </span>
              <HugeiconsIcon
                icon={ArrowRight01Icon}
                size={16}
                strokeWidth={2}
                className="text-muted-foreground/60"
              />
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
