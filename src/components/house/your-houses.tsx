import { Link } from "@tanstack/react-router"
import { HugeiconsIcon } from "@hugeicons/react"
import {
  Add01Icon,
  ArrowRight01Icon,
  Home01Icon,
} from "@hugeicons/core-free-icons"

import { HouseRowBalance } from "@/components/house/house-row-balance"
import { canAddCharge } from "@/lib/house-permissions"
import { formatMoney } from "@/lib/settle"
import type { OwnedRoomDto } from "@/server/rooms"

/**
 * Houses pinned on Home, above the bills and trips that come and go. A single
 * house also gets a shortcut to add a charge.
 */
export function YourHouses({ houses }: { houses: OwnedRoomDto[] }) {
  if (houses.length === 0) return null

  const title = houses.length === 1 ? "Your house" : "Your houses"
  const only = houses.length === 1 ? houses[0] : null

  return (
    <section className="animate-rise-delay mt-8" aria-label={title}>
      <h2 className="flex min-h-11 items-center px-1 text-[13px] font-medium text-muted-foreground">
        {title}
      </h2>
      <ul className="group-list group-list-inset mt-1">
        {houses.map((house) => (
          <HouseRow key={house.code} house={house} />
        ))}
        {only && canAddCharge(only.viewerRole ?? "VISITOR") ? (
          <li className="see-all-row">
            <Link
              to="/r/$code/new"
              params={{ code: only.code }}
              search={{}}
              className="group-row-hit min-h-12 w-full justify-center gap-1.5 text-[14px] font-medium text-primary"
            >
              <HugeiconsIcon icon={Add01Icon} size={16} strokeWidth={2.2} />
              Add charge
            </Link>
          </li>
        ) : null}
      </ul>
    </section>
  )
}

function HouseRow({ house }: { house: OwnedRoomDto }) {
  const { balanceCents, currency, housemateCount = 0 } = house
  return (
    <li>
      <Link
        to="/r/$code"
        params={{ code: house.code }}
        className="group-row-hit w-full"
      >
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
          <HugeiconsIcon icon={Home01Icon} size={18} strokeWidth={1.8} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[16px] font-medium text-foreground">
            {house.name}
          </span>
          <span className="block text-[13px] text-muted-foreground">
            {housemateCount === 1
              ? "1 housemate"
              : `${housemateCount} housemates`}
          </span>
        </span>
        {balanceCents && currency ? (
          <span className="shrink-0 text-right leading-snug tabular-nums">
            <span className="block text-[13px] text-muted-foreground">
              {balanceCents < 0 ? "You owe" : "You get back"}
            </span>
            <span className="block text-[16px] font-semibold text-foreground">
              {formatMoney(Math.abs(balanceCents), currency)}
            </span>
          </span>
        ) : (
          <HouseRowBalance balanceCents={balanceCents} currency={currency} />
        )}
        <HugeiconsIcon
          icon={ArrowRight01Icon}
          size={16}
          strokeWidth={2}
          className="-ml-1 shrink-0 text-muted-foreground"
        />
      </Link>
    </li>
  )
}
