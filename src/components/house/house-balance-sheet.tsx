import { useMemo, useState } from "react"
import { HugeiconsIcon } from "@hugeicons/react"
import {
  ArrowDown01Icon,
  CheckmarkCircle02Icon,
} from "@hugeicons/core-free-icons"

import { BalanceBar } from "@/components/balance-bar"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import { joinPersonNames } from "@/lib/dinner-settle-all"
import { explainHouseNet } from "@/lib/house-ledger"
import type { HouseChargePart } from "@/lib/house-ledger"
import { formatMoney } from "@/lib/settle"
import type { BalanceLine, Transfer } from "@/lib/settle"
import { cn } from "@/lib/utils"
import type { RoomDto } from "@/server/rooms"

/** Settled charges listed when opened; older ones are only counted. */
const SETTLED_ROWS = 10

/**
 * Why the hero shows that amount: the charges still open on each side, what is
 * already settled apart, and who pays whom.
 */
export function HouseBalanceSheet({
  room,
  memberId,
  nets,
  transfers,
  open,
  onOpenChange,
}: {
  room: RoomDto
  memberId: string
  nets: BalanceLine[]
  transfers: Transfer[]
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const [settledOpen, setSettledOpen] = useState(false)
  const { youCovered, coveredForYou, settled, aheadCents } = useMemo(
    () => explainHouseNet(memberId, room.expenses, room.settlements),
    [memberId, room]
  )
  const money = (cents: number) => formatMoney(cents, room.currency)
  const signed = (cents: number) =>
    `${cents < 0 ? "−" : cents > 0 ? "+" : ""}${money(Math.abs(cents))}`

  const myNet = nets.find((row) => row.memberId === memberId)?.netCents ?? 0
  const netLabel =
    myNet < 0 ? "You owe" : myNet > 0 ? "You get back" : "You're square"
  const title =
    myNet < 0
      ? `Why you owe ${money(-myNet)}`
      : myNet > 0
        ? `Why you get back ${money(myNet)}`
        : "Why you're square"

  const payerIds = new Set(coveredForYou.map((row) => row.paidById))
  const payerName =
    payerIds.size === 1
      ? room.members.find((member) => payerIds.has(member.id))?.name
      : undefined

  const standing = nets
    .filter((row) => row.netCents !== 0)
    .sort((a, b) => a.netCents - b.netCents)
  const maxCents = Math.max(0, ...standing.map((row) => Math.abs(row.netCents)))

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        className="flex max-h-[92dvh] flex-col gap-0 rounded-t-3xl bg-background p-0"
      >
        <div className="mx-auto flex min-h-0 w-full max-w-content flex-1 flex-col">
          <SheetHeader className="gap-0.5 px-4 pt-4 pr-14 pb-3 text-left">
            <SheetTitle className="font-display text-[22px] leading-tight font-bold tracking-tight">
              {title}
            </SheetTitle>
            <SheetDescription className="text-[15px] leading-snug">
              Only charges that are still open.
            </SheetDescription>
          </SheetHeader>

          <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-[calc(env(safe-area-inset-bottom,0px)+1rem)]">
            <ul className="group-list">
              <ChargeGroup
                label="You covered for others"
                sign=""
                rows={youCovered}
                money={money}
              />
              <ChargeGroup
                label={`${payerName ?? "Others"} covered for you`}
                sign="−"
                rows={coveredForYou}
                money={money}
              />
              {aheadCents !== 0 ? (
                <li className="group-row justify-between">
                  <span className="font-medium">
                    {aheadCents > 0 ? "You paid ahead" : "Paid to you ahead"}
                  </span>
                  <span className="font-medium tabular-nums">
                    {aheadCents < 0 ? "−" : ""}
                    {money(Math.abs(aheadCents))}
                  </span>
                </li>
              ) : null}
              <li className="group-row min-h-13 justify-between">
                <span className="font-medium">{netLabel}</span>
                <span className="font-display text-lg font-bold tabular-nums">
                  {money(Math.abs(myNet))}
                </span>
              </li>
            </ul>

            {settled.length > 0 ? (
              <div className="group-list mt-3">
                <button
                  type="button"
                  aria-expanded={settledOpen}
                  className="group-row-hit w-full text-left"
                  onClick={() => setSettledOpen((on) => !on)}
                >
                  <HugeiconsIcon
                    icon={CheckmarkCircle02Icon}
                    size={18}
                    strokeWidth={2}
                    className="shrink-0 text-primary"
                  />
                  <span className="min-w-0 flex-1">
                    Already settled
                    <span className="text-[13px] text-muted-foreground">
                      {" "}
                      · {settled.length}{" "}
                      {settled.length === 1 ? "charge" : "charges"}
                    </span>
                  </span>
                  <HugeiconsIcon
                    icon={ArrowDown01Icon}
                    size={16}
                    strokeWidth={2}
                    className={cn(
                      "shrink-0 text-muted-foreground transition-transform",
                      settledOpen && "rotate-180"
                    )}
                  />
                </button>
                {settledOpen ? (
                  <ul className="px-4 pb-3 pl-[46px] text-[13px] text-muted-foreground">
                    {settled.slice(0, SETTLED_ROWS).map((row) => (
                      <li
                        key={row.expenseId}
                        className="flex justify-between gap-3 py-1"
                      >
                        <span className="min-w-0 break-words">{row.title}</span>
                        <span className="shrink-0 tabular-nums">
                          {money(row.totalCents)}
                        </span>
                      </li>
                    ))}
                    {settled.length > SETTLED_ROWS ? (
                      <li className="py-1">
                        And {settled.length - SETTLED_ROWS} older
                      </li>
                    ) : null}
                  </ul>
                ) : null}
              </div>
            ) : null}

            {transfers.length > 0 ? (
              <section className="mt-6" aria-labelledby="house-who-pays">
                <h3 id="house-who-pays" className="text-[15px] font-semibold">
                  Who pays whom
                </h3>
                <p className="mt-1 text-[15px] leading-snug text-muted-foreground">
                  {standingSentence(standing, memberId)}
                </p>
                <ul className="mt-2">
                  {standing.map((row) => (
                    <li
                      key={row.memberId}
                      className="flex min-h-9 items-center gap-3 text-[14px]"
                    >
                      <span
                        className={cn(
                          "w-20 shrink-0 truncate",
                          row.memberId === memberId && "font-medium"
                        )}
                      >
                        {row.memberId === memberId ? "You" : row.name}
                      </span>
                      <BalanceBar
                        cents={row.netCents}
                        maxCents={maxCents}
                        centered
                      />
                      <span className="w-20 shrink-0 text-right font-medium tabular-nums">
                        {signed(row.netCents)}
                      </span>
                    </li>
                  ))}
                </ul>
                <ul className="group-list mt-3">
                  {transfers.map((transfer) => (
                    <li
                      key={`${transfer.fromId}:${transfer.toId}`}
                      className="group-row justify-between"
                    >
                      <span className="min-w-0 break-words">
                        {transfer.fromId === memberId
                          ? "You pay"
                          : `${transfer.fromName} pays`}{" "}
                        {transfer.toId === memberId ? "you" : transfer.toName}
                      </span>
                      <span className="shrink-0 font-medium tabular-nums">
                        {money(transfer.amountCents)}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  )
}

/** "Only Daniela still owes. That money goes to you and Saul." */
function standingSentence(standing: BalanceLine[], memberId: string): string {
  const meFirst = [...standing].sort(
    (a, b) =>
      Number(b.memberId === memberId) - Number(a.memberId === memberId)
  )
  const debtors = meFirst.filter((row) => row.netCents < 0)
  const creditors = meFirst.filter((row) => row.netCents > 0)
  const you = (row: BalanceLine, word: string) =>
    row.memberId === memberId ? word : row.name
  const owe =
    debtors.length === 1
      ? `Only ${you(debtors[0], "you")} still ${debtors[0].memberId === memberId ? "owe" : "owes"}.`
      : `${joinPersonNames(debtors.map((row) => you(row, "You")))} still owe.`
  return `${owe} That money goes to ${joinPersonNames(creditors.map((row) => you(row, "you")))}.`
}

function ChargeGroup({
  label,
  sign,
  rows,
  money,
}: {
  label: string
  sign: string
  rows: HouseChargePart[]
  money: (cents: number) => string
}) {
  if (rows.length === 0) return null
  const total = rows.reduce((sum, row) => sum + row.leftCents, 0)
  return (
    <li className="px-4 pt-3 pb-2.5">
      <p className="flex justify-between gap-3 text-[15px] font-medium">
        <span className="min-w-0 break-words">{label}</span>
        <span className="shrink-0 tabular-nums">
          {sign}
          {money(total)}
        </span>
      </p>
      <ul className="mt-1 text-[13px] text-muted-foreground">
        {rows.map((row) => (
          <li key={row.expenseId} className="flex justify-between gap-3 py-1">
            <span className="min-w-0 break-words">
              {row.title}
              {row.leftCents < row.totalCents
                ? ` · part of ${money(row.totalCents)}`
                : ""}
            </span>
            <span className="shrink-0 tabular-nums">
              {money(row.leftCents)}
            </span>
          </li>
        ))}
      </ul>
    </li>
  )
}
