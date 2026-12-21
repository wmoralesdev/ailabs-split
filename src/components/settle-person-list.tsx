import { useState } from "react"
import { HugeiconsIcon } from "@hugeicons/react"
import {
  ArrowDown01Icon,
  ArrowRight01Icon,
  CheckmarkCircle02Icon,
} from "@hugeicons/core-free-icons"

import { BalanceBar } from "@/components/balance-bar"
import { amountWithCode } from "@/lib/dinner-settle-all"
import type { PersonBalance, ReceiveItem } from "@/lib/dinner-settle-all"
import { roomKindLabel } from "@/lib/room-kind"
import { cn } from "@/lib/utils"

function personHint(netCents: number): string {
  if (netCents > 0) return "owes you"
  if (netCents < 0) return "you owe"
  return "even"
}

/**
 * Who owes whom across every room: one bar per person. Opening a person shows
 * the bills, trips and houses behind the amount, and marks payments received.
 */
export function SettlePersonList({
  people,
  showCode,
  receivingKey,
  disabled,
  onOpenRoom,
  onReceive,
}: {
  people: PersonBalance[]
  /** Several currencies in play: say which one each amount is in. */
  showCode: boolean
  receivingKey: string | null
  disabled: boolean
  onOpenRoom: (code: string) => void
  onReceive: (input: {
    key: string
    label: string
    items: ReceiveItem[]
  }) => void
}) {
  const [openKey, setOpenKey] = useState<string | null>(
    people.length === 1 ? people[0].key : null
  )
  const centered =
    people.some((person) => person.netCents > 0) &&
    people.some((person) => person.netCents < 0)
  // Bars only compare amounts in the same currency.
  const maxByCurrency = new Map<string, number>()
  for (const person of people) {
    maxByCurrency.set(
      person.currency,
      Math.max(
        maxByCurrency.get(person.currency) ?? 0,
        Math.abs(person.netCents)
      )
    )
  }

  function signed(cents: number, currency: string): string {
    const sign = cents > 0 ? "+" : cents < 0 ? "−" : ""
    return `${sign}${amountWithCode(Math.abs(cents), currency, showCode)}`
  }

  return (
    <ul className="group-list" aria-label="Who owes whom">
      {people.map((person) => {
        const open = openKey === person.key
        const receivable = person.rows.filter((row) => row.receive !== null)
        const receivableItems = receivable.flatMap((row) => row.receive ?? [])
        const receivableTotal = amountWithCode(
          receivableItems.reduce((sum, item) => sum + item.amountCents, 0),
          person.currency,
          showCode
        )
        return (
          <li key={person.key}>
            <button
              type="button"
              aria-expanded={open}
              className="group-row-hit w-full text-left"
              onClick={() => setOpenKey(open ? null : person.key)}
            >
              <span className="w-20 shrink-0">
                <span className="block truncate font-medium text-foreground">
                  {person.name}
                </span>
                <span className="block text-[13px] text-muted-foreground">
                  {personHint(person.netCents)}
                </span>
              </span>
              <BalanceBar
                cents={person.netCents}
                maxCents={maxByCurrency.get(person.currency) ?? 0}
                centered={centered}
              />
              <span className="shrink-0 text-right font-semibold tabular-nums">
                {signed(person.netCents, person.currency)}
              </span>
              <HugeiconsIcon
                icon={ArrowDown01Icon}
                size={16}
                strokeWidth={2}
                className={cn(
                  "-ml-1 shrink-0 text-muted-foreground transition-transform",
                  open && "rotate-180"
                )}
              />
            </button>
            {open ? (
              <ul className="pb-2">
                {person.rows.map((row) => {
                  const { receive } = row
                  const amount = amountWithCode(
                    Math.abs(row.netCents),
                    person.currency,
                    showCode
                  )
                  const saving = receivingKey === row.key
                  return (
                    <li key={row.key} className="flex items-center">
                      <button
                        type="button"
                        className={cn(
                          "group-row-hit min-h-11 min-w-0 flex-1 text-left",
                          receive && "pr-2"
                        )}
                        onClick={() => onOpenRoom(row.code)}
                      >
                        <span className="min-w-0 flex-1 truncate">
                          {row.roomName}
                          <span className="text-[13px] text-muted-foreground">
                            {" "}
                            · {roomKindLabel(row.kind)}
                          </span>
                        </span>
                        <span className="shrink-0 tabular-nums">
                          {signed(row.netCents, person.currency)}
                        </span>
                        {receive ? null : (
                          <HugeiconsIcon
                            icon={ArrowRight01Icon}
                            size={16}
                            strokeWidth={2}
                            className="-ml-1 shrink-0 text-muted-foreground"
                          />
                        )}
                      </button>
                      {receive ? (
                        <button
                          type="button"
                          disabled={disabled}
                          aria-label={`Mark ${amount} from ${person.name} for ${row.roomName} received`}
                          title="Mark received"
                          onClick={() =>
                            onReceive({
                              key: row.key,
                              label: `Marked ${amount} from ${person.name} received`,
                              items: receive,
                            })
                          }
                          className="mr-2 flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 data-[saving=true]:text-primary"
                          data-saving={saving}
                        >
                          <HugeiconsIcon
                            icon={CheckmarkCircle02Icon}
                            size={24}
                            strokeWidth={1.75}
                            className={
                              saving ? "motion-safe:animate-pulse" : ""
                            }
                          />
                        </button>
                      ) : null}
                    </li>
                  )
                })}
                {receivable.length > 1 ? (
                  <li>
                    <button
                      type="button"
                      disabled={disabled}
                      className="group-row-hit min-h-11 w-full justify-center font-semibold text-primary disabled:opacity-50"
                      onClick={() =>
                        onReceive({
                          key: person.key,
                          label: `Marked ${receivableTotal} from ${person.name} received`,
                          items: receivableItems,
                        })
                      }
                    >
                      {receivingKey === person.key
                        ? "Saving…"
                        : `Mark ${receivableTotal} received`}
                    </button>
                  </li>
                ) : null}
              </ul>
            ) : null}
          </li>
        )
      })}
    </ul>
  )
}
