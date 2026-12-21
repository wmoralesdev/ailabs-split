import { useState } from "react"
import { Link } from "@tanstack/react-router"
import type { useNavigate } from "@tanstack/react-router"

import { ChipRow } from "@/components/chip-row"
import { CreateHouseForm } from "@/components/house/create-house-form"
import { pickPreferredHouse } from "@/lib/preferred-house"
import { useRecentTrips } from "@/lib/recent-trips"
import type { OwnedRoomDto } from "@/server/rooms"

export function HouseLanding({
  navigate,
  displayName,
  houses,
}: {
  navigate: ReturnType<typeof useNavigate>
  displayName: string
  houses: OwnedRoomDto[]
}) {
  const recentTrips = useRecentTrips()
  const [creating, setCreating] = useState(false)
  const [picked, setPicked] = useState<string | null>(null)

  // A background refresh must not undo the house someone just tapped.
  const house =
    houses.find((row) => row.code === picked) ??
    pickPreferredHouse(
      houses,
      recentTrips.map((trip) => trip.code)
    )

  if (!house || creating) {
    return (
      <CreateHouseForm
        navigate={navigate}
        displayName={displayName}
        secondaryAction={
          house
            ? {
                label: `Open ${house.name}`,
                onClick: () =>
                  void navigate({
                    to: "/r/$code",
                    params: { code: house.code },
                  }),
              }
            : undefined
        }
      />
    )
  }

  return (
    <div className="flex flex-col gap-3">
      {houses.length > 1 ? (
        <ChipRow role="group" aria-label="Your houses" bleed>
          {houses.map((row) => (
            <button
              key={row.code}
              type="button"
              className="person-chip"
              aria-pressed={row.code === house.code}
              onClick={() => setPicked(row.code)}
            >
              {row.name}
            </button>
          ))}
        </ChipRow>
      ) : null}
      <Link
        to="/r/$code"
        params={{ code: house.code }}
        className="split-cta cta-lg w-full"
      >
        <span className="truncate">Open {house.name}</span>
      </Link>
      <button
        type="button"
        className="text-action self-center text-[15px]"
        onClick={() => setCreating(true)}
      >
        Start another house
      </button>
    </div>
  )
}
