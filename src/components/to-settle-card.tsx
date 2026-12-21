import { useCallback, useEffect, useMemo, useState } from "react"
import { useNavigate } from "@tanstack/react-router"
import { useMutation, useQueries, useQueryClient } from "@tanstack/react-query"
import { HugeiconsIcon } from "@hugeicons/react"
import {
  ArrowRight01Icon,
  CheckmarkCircle02Icon,
} from "@hugeicons/core-free-icons"
import { toast } from "sonner"

import { PaymentProofSheet } from "@/components/payment-proof-sheet"
import { Button } from "@/components/ui/button"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import {
  buildSettleAllCard,
  candidateDinnerCodes,
  dinnerSettleLine,
  formatLineAmount,
  formatLinePayHint,
  formatPayAllSummary,
  amountWithCode,
  formatGroupAmount,
  formatSettleDetail,
  incomingGroups,
  outgoingSettleItems,
  readHiddenDinnerCodes,
} from "@/lib/dinner-settle-all"
import type { DinnerSettleLine, ReceiveItem } from "@/lib/dinner-settle-all"
import { mergeHiddenRoomCodes } from "@/lib/hidden-rooms"
import { formatMoney } from "@/lib/settle"
import { listRecentTrips } from "@/lib/recent-trips"
import { roomKeys, roomQueryOptions } from "@/lib/room-query"
import { deleteSettlements, recordSettlements } from "@/server/rooms"
import type { OwnedRoomDto } from "@/server/rooms"

type Candidate = { code: string; memberId: string }

function readCandidates(
  yours: readonly OwnedRoomDto[],
  extraHidden: readonly string[]
): Candidate[] {
  const hidden = readHiddenDinnerCodes(extraHidden)
  const codes = candidateDinnerCodes({
    recent: listRecentTrips(),
    yours,
    hidden,
  })
  const seatByCode = new Map(
    yours.flatMap((room) => (room.memberId ? [[room.code, room.memberId]] : []))
  )
  const out: Candidate[] = []
  for (const code of codes) {
    // The account's own seat: what it owes is the same on every device.
    const memberId = seatByCode.get(code)
    if (memberId) out.push({ code, memberId })
  }
  return out
}

export function ToSettleCard({
  yours,
  serverHiddenCodes,
  revision = 0,
}: {
  yours: readonly OwnedRoomDto[]
  serverHiddenCodes: readonly string[]
  revision?: number
}) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [candidates, setCandidates] = useState<Candidate[]>([])
  const [listOpen, setListOpen] = useState(false)
  const [proofOpen, setProofOpen] = useState(false)

  const refreshCandidates = useCallback(() => {
    mergeHiddenRoomCodes([...serverHiddenCodes])
    setCandidates(readCandidates(yours, serverHiddenCodes))
  }, [serverHiddenCodes, yours])

  useEffect(() => {
    refreshCandidates()
    window.addEventListener("focus", refreshCandidates)
    return () => window.removeEventListener("focus", refreshCandidates)
  }, [refreshCandidates, revision])

  const queries = useQueries({
    queries: candidates.map(({ code, memberId }) =>
      roomQueryOptions(code, memberId)
    ),
  })

  const lines = useMemo(() => {
    const next: DinnerSettleLine[] = []
    for (const [index, candidate] of candidates.entries()) {
      const room = queries[index]?.data
      if (!room) continue
      const line = dinnerSettleLine(room, candidate.memberId)
      if (line) next.push(line)
    }
    return next
  }, [candidates, queries])

  const card = buildSettleAllCard(lines)
  const payAll = card ? formatPayAllSummary(card) : null
  const payItems = card ? outgoingSettleItems(card.lines) : []
  const waiting = queries.some((query) => query.isPending)

  const invalidateLines = async () => {
    if (!card) return
    await Promise.all(
      card.lines.map((line) =>
        queryClient.invalidateQueries({ queryKey: roomKeys.room(line.code) })
      )
    )
    refreshCandidates()
  }

  const deleteMutation = useMutation({
    mutationFn: (items: Array<{ code: string; settlementId: string }>) =>
      deleteSettlements({ data: { items } }),
    onSuccess: async () => {
      await invalidateLines()
      toast.success("Payments undone")
    },
    onError: (error) => {
      toast.error(
        error instanceof Error ? error.message : "Could not undo payments"
      )
    },
  })

  const recordMutation = useMutation({
    mutationFn: (input: {
      items: typeof payItems
      proof?: { base64: string; mimeType: "image/jpeg" }
    }) => recordSettlements({ data: input }),
    onSuccess: async (created) => {
      setProofOpen(false)
      await invalidateLines()
      const count = created.length
      toast.success("Payments recorded", {
        description: `${count} ${count === 1 ? "payment" : "payments"}`,
        action: {
          label: "Undo",
          onClick: () =>
            deleteMutation.mutate(
              created.map((settlement) => ({
                code: settlement.code,
                settlementId: settlement.id,
              }))
            ),
        },
      })
    },
    onError: (error) => {
      toast.error(
        error instanceof Error ? error.message : "Could not record payments"
      )
    },
  })

  const [receivingKey, setReceivingKey] = useState<string | null>(null)
  const receiveMutation = useMutation({
    mutationFn: (input: { key: string; label: string; items: ReceiveItem[] }) =>
      recordSettlements({ data: { items: input.items } }),
    onMutate: (input) => setReceivingKey(input.key),
    onSettled: () => setReceivingKey(null),
    onSuccess: async (created, input) => {
      await invalidateLines()
      toast.success(input.label, {
        action: {
          label: "Undo",
          onClick: () =>
            deleteMutation.mutate(
              created.map((settlement) => ({
                code: settlement.code,
                settlementId: settlement.id,
              }))
            ),
        },
      })
    },
    onError: (error) => {
      toast.error(
        error instanceof Error ? error.message : "Could not mark received"
      )
    },
  })

  if (waiting && !card) return null
  if (!card) {
    // Has bills, trips or houses but nobody owes anything: say so.
    return candidates.length > 0 || yours.length > 0 ? <EvenCard /> : null
  }

  const detail = formatSettleDetail(card)
  const groups = incomingGroups(card.lines)
  const payLines = card.lines.filter((line) => line.oweCents > 0)
  const busy = receiveMutation.isPending || deleteMutation.isPending
  const showCode = card.buckets.length > 1
  const owe = card.buckets
    .filter((bucket) => bucket.oweCents > 0)
    .map((bucket) => amountWithCode(bucket.oweCents, bucket.currency, showCode))
  const owed = card.buckets
    .filter((bucket) => bucket.owedCents > 0)
    .map((bucket) =>
      amountWithCode(bucket.owedCents, bucket.currency, showCode)
    )
  const nets = card.buckets
    .map((bucket) => ({
      currency: bucket.currency,
      cents: bucket.owedCents - bucket.oweCents,
    }))
    .filter((net) => net.cents !== 0)
  const singleNet = nets.length === 1 ? nets[0] : undefined
  const netLabel =
    nets.length === 0
      ? "Overall, you're even"
      : singleNet
        ? singleNet.cents > 0
          ? "Overall, you get back"
          : "Overall, you owe"
        : "Overall"
  const netAmounts =
    nets.length === 0
      ? [amountWithCode(0, card.buckets[0]?.currency ?? "USD", false)]
      : nets.map((net) => {
          const amount = amountWithCode(
            Math.abs(net.cents),
            net.currency,
            showCode
          )
          if (singleNet) return amount
          return `${net.cents > 0 ? "+" : "−"}${amount}`
        })
  const breakdown = [
    ...(owed.length > 0
      ? [{ label: "Owed to you", amount: owed.join(" · "), tone: "in" }]
      : []),
    ...(owe.length > 0
      ? [{ label: "You owe", amount: owe.join(" · "), tone: "out" }]
      : []),
  ]

  function openDinnerSettle(code: string) {
    setListOpen(false)
    void navigate({ to: "/r/$code/settle", params: { code } })
  }

  function confirmPayAll(proof?: { base64: string; mimeType: "image/jpeg" }) {
    if (payItems.length === 0) return
    recordMutation.mutate({ items: payItems, ...(proof ? { proof } : {}) })
  }

  return (
    <>
      <button
        type="button"
        data-testid="to-settle-card"
        aria-haspopup="dialog"
        onClick={() => setListOpen(true)}
        className="mt-4 w-full rounded-[20px] bg-primary py-3 pr-3 pl-4 text-left text-primary-foreground transition-[transform,filter] duration-200 outline-none hover:brightness-105 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background motion-safe:hover:-translate-y-px motion-safe:active:translate-y-px"
      >
        <span className="flex items-center gap-3">
          <span className="min-w-0 flex-1">
            <span className="block text-[12px] opacity-80">{netLabel}</span>
            <span className="block truncate font-display text-[26px] leading-tight font-extrabold tracking-tight tabular-nums">
              {netAmounts.join(" · ")}
            </span>
          </span>
          <span className="shrink-0 rounded-full bg-primary-foreground px-3.5 py-2 text-[13.5px] font-semibold text-primary">
            Settle up
          </span>
        </span>
        {breakdown.length > 0 ? (
          <span className="mt-2.5 flex flex-wrap gap-x-3.5 gap-y-1 border-t border-primary-foreground/20 pt-2 text-[12.5px]">
            {breakdown.map((side) => (
              <span key={side.label} className="inline-flex items-center gap-1.5">
                <span
                  aria-hidden
                  className={
                    side.tone === "in"
                      ? "size-1.5 rounded-full bg-[#7ee2a0]"
                      : "size-1.5 rounded-full bg-[#ffb38a]"
                  }
                />
                <span className="opacity-85">{side.label}</span>
                <span className="font-semibold tabular-nums">
                  {side.amount}
                </span>
              </span>
            ))}
          </span>
        ) : null}
      </button>

      <Sheet open={listOpen} onOpenChange={setListOpen}>
        <SheetContent
          side="bottom"
          className="flex max-h-[92dvh] flex-col gap-0 rounded-t-3xl bg-background p-0"
        >
          <div className="mx-auto flex min-h-0 w-full max-w-content flex-1 flex-col">
            <SheetHeader className="gap-0.5 px-4 pt-4 pb-3 text-left">
              <SheetTitle className="font-display text-[22px] font-bold tracking-tight">
                Settle everything
              </SheetTitle>
              <SheetDescription className="text-[15px] leading-snug">
                {detail}
              </SheetDescription>
            </SheetHeader>

            <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
              {payLines.length > 0 ? (
                <section>
                  <h3 className="px-1 pb-1.5 text-[13px] font-medium text-muted-foreground">
                    You pay
                  </h3>
                  <ul className="group-list">
                    {payLines.map((line) => (
                      <li key={line.code}>
                        <button
                          type="button"
                          className="group-row-hit w-full text-left"
                          onClick={() => openDinnerSettle(line.code)}
                        >
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-medium text-foreground">
                              {line.name}
                            </span>
                            <span className="mt-0.5 block text-[13px] text-muted-foreground">
                              {formatLinePayHint(line)}
                            </span>
                          </span>
                          <span className="shrink-0 text-[15px] font-semibold tabular-nums">
                            {formatLineAmount(line)}
                          </span>
                          <HugeiconsIcon
                            icon={ArrowRight01Icon}
                            size={16}
                            strokeWidth={2}
                            className="shrink-0 text-muted-foreground"
                          />
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}

              {groups.map((group) => {
                const total = formatGroupAmount(group)
                const groupLabel = `Marked ${total} from ${group.name} received`
                return (
                  <section
                    key={group.key}
                    className={
                      payLines.length > 0 || group !== groups[0] ? "mt-5" : ""
                    }
                  >
                    <h3 className="flex items-baseline justify-between gap-3 px-1 pb-1.5 text-[13px] font-medium text-muted-foreground">
                      <span className="truncate">From {group.name}</span>
                      <span className="shrink-0 tabular-nums">{total}</span>
                    </h3>
                    <ul className="group-list">
                      {group.rows.map((row) => {
                        const amount = formatMoney(
                          row.amountCents,
                          row.currency
                        )
                        const saving = receivingKey === row.key
                        return (
                          <li key={row.key} className="flex items-center">
                            <button
                              type="button"
                              className="group-row-hit min-w-0 flex-1 pr-2 text-left"
                              onClick={() => openDinnerSettle(row.code)}
                            >
                              <span className="min-w-0 flex-1 truncate font-medium text-foreground">
                                {row.billName}
                              </span>
                              <span className="shrink-0 text-[15px] font-semibold tabular-nums">
                                {amount}
                              </span>
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              aria-label={`Mark ${amount} from ${group.name} for ${row.billName} received`}
                              title="Mark received"
                              onClick={() =>
                                receiveMutation.mutate({
                                  key: row.key,
                                  label: `Marked ${amount} from ${group.name} received`,
                                  items: row.items,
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
                          </li>
                        )
                      })}
                      {group.rows.length > 1 ? (
                        <li>
                          <button
                            type="button"
                            disabled={busy}
                            className="group-row-hit w-full justify-center font-semibold text-primary disabled:opacity-50"
                            onClick={() =>
                              receiveMutation.mutate({
                                key: group.key,
                                label: groupLabel,
                                items: group.items,
                              })
                            }
                          >
                            {receivingKey === group.key
                              ? "Saving…"
                              : `Mark all ${total} from ${group.name} received`}
                          </button>
                        </li>
                      ) : null}
                    </ul>
                  </section>
                )
              })}
            </div>

            {payAll ? (
              <SheetFooter className="pb-safe border-t border-border px-4 pt-3">
                <Button
                  type="button"
                  className="cta-lg"
                  onClick={() => {
                    setListOpen(false)
                    setProofOpen(true)
                  }}
                >
                  I paid all of it
                </Button>
              </SheetFooter>
            ) : null}
          </div>
        </SheetContent>
      </Sheet>

      <PaymentProofSheet
        transfer={null}
        summary={payAll}
        currency={card.buckets[0]?.currency ?? "USD"}
        memberId={card.lines[0]?.memberId ?? ""}
        open={proofOpen}
        saving={recordMutation.isPending}
        onOpenChange={(next) => {
          if (recordMutation.isPending) return
          setProofOpen(next)
        }}
        onConfirm={confirmPayAll}
      />
    </>
  )
}

/** Quiet stand-in for the balance card when every balance is zero. */
function EvenCard() {
  return (
    <div
      data-testid="to-settle-card-even"
      className="mt-3 flex items-center gap-3 rounded-[20px] bg-[color-mix(in_srgb,var(--primary)_14%,var(--card))] py-3 pr-3 pl-4"
    >
      <span className="min-w-0 flex-1">
        <span className="block text-[12px] text-muted-foreground">
          Overall
        </span>
        <span className="block font-display text-[26px] leading-tight font-extrabold tracking-tight text-foreground">
          All even
        </span>
      </span>
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
        <HugeiconsIcon icon={CheckmarkCircle02Icon} size={22} strokeWidth={2} />
      </span>
    </div>
  )
}
