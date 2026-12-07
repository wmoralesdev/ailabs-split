import { useMemo, useRef, useState } from "react"
import type { Dispatch, SetStateAction } from "react"
import { toast } from "sonner"
import { HugeiconsIcon } from "@hugeicons/react"
import {
  Add01Icon,
  Delete02Icon,
  MinusSignIcon,
} from "@hugeicons/core-free-icons"

import { ChipRow, EveryoneChip } from "@/components/chip-row"
import { ItemSplitSheet } from "@/components/dinner/item-split-sheet"
import { LineQtyName } from "@/components/dinner/line-qty-name"
import { OwingAmount } from "@/components/dinner/owing-amount"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { itemSplitSummary } from "@/lib/dinner-labels"
import {
  assignRestToMember,
  computedTotalWithoutPrintedForce,
  computeDinnerSplit,
  lineAmountCents,
  manualTip,
  payableBillItems,
  resolveManualFee,
  splitLineItem,
  splitLineItemShares,
  tipCentsFromPercent,
  withForcedPrintedTotal,
} from "@/lib/dinner-split"
import type { CheckPayload, LineItem, ManualFeeUnit } from "@/lib/dinner-split"
import {
  atmDigitsFromInput,
  atmDigitsToCents,
  currencyFractionDigits,
  formatAtmAmount,
  formatAtmAmountInput,
} from "@/lib/atm-amount"
import { formatMoney } from "@/lib/settle"
import { cn } from "@/lib/utils"
import type { RoomMemberDto } from "@/server/rooms"

/**
 * The items on a ticket, who had each, tip and fees, totals and what each
 * person owes. Shared by bills and by trip and house expenses split by item.
 */
export function TicketItemsEditor({
  payload,
  setPayload,
  members,
  currency,
  selfMemberId,
  readOnly = false,
}: {
  payload: CheckPayload
  setPayload: Dispatch<SetStateAction<CheckPayload>>
  members: RoomMemberDto[]
  currency: string
  selfMemberId: string
  readOnly?: boolean
}) {
  const fd = currencyFractionDigits(currency)
  const itemNameRef = useRef<HTMLInputElement>(null)
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null)
  const [newName, setNewName] = useState("")
  const [newQty, setNewQty] = useState(1)
  const [newAmount, setNewAmount] = useState("")
  const [customTip, setCustomTip] = useState("")
  const [feeName, setFeeName] = useState("")
  const [feeAmount, setFeeAmount] = useState("")
  const [feePercent, setFeePercent] = useState("")
  const [feeUnit, setFeeUnit] = useState<ManualFeeUnit>("amount")
  const [showFee, setShowFee] = useState(false)
  const [addingItem, setAddingItem] = useState(false)

  const nameById = useMemo(
    () => new Map(members.map((member) => [member.id, member.name])),
    [members]
  )
  const split = useMemo(
    () =>
      computeDinnerSplit({
        items: payload.items,
        adjustments: payload.adjustments,
        tip: payload.tip,
        notedTotalCents: payload.notedTotalCents,
      }),
    [payload]
  )
  const selectedItem =
    payload.items.find((item) => item.id === selectedItemId) ?? null
  const selectedIndex = payload.items.findIndex(
    (item) => item.id === selectedItemId
  )
  const previousItem =
    selectedIndex > 0 ? (payload.items[selectedIndex - 1] ?? null) : null

  const showTipChips = payload.tip.amountCents === 0
  const pendingFee = resolveManualFee({
    unit: feeUnit,
    amountDigits: feeAmount,
    percentText: feePercent,
    fractionDigits: fd,
    itemSubtotalCents: split.itemSubtotalCents,
  })

  function addManualItem() {
    if (readOnly) return
    const unitPriceCents = atmDigitsToCents(newAmount, fd)
    if (!newName.trim() || unitPriceCents <= 0) {
      toast.error("Add a name and amount")
      return
    }
    const quantity = Math.max(1, newQty)
    const amountCents = lineAmountCents(unitPriceCents, quantity)
    const item: LineItem = {
      id: crypto.randomUUID(),
      name: newName.trim(),
      quantity,
      unitPriceCents,
      amountCents,
      modifiers: [],
      source: "MANUAL",
      confidence: null,
      split:
        members.length === 1
          ? { mode: "EQUAL", memberIds: [members[0].id] }
          : { mode: "UNASSIGNED" },
    }
    setPayload((prev) => ({ ...prev, items: [...prev.items, item] }))
    setNewName("")
    setNewQty(1)
    setNewAmount("")
    itemNameRef.current?.focus()
  }

  function setItemSplit(itemId: string, memberIds: string[]) {
    if (readOnly) return
    setPayload((prev) => ({
      ...prev,
      items: prev.items.map((item) =>
        item.id === itemId
          ? {
              ...item,
              split:
                memberIds.length === 0
                  ? { mode: "UNASSIGNED" }
                  : { mode: "EQUAL", memberIds },
            }
          : item
      ),
    }))
  }

  function toggleItemMember(item: LineItem, memberId: string) {
    const current = item.split.mode === "EQUAL" ? item.split.memberIds : []
    setItemSplit(
      item.id,
      current.includes(memberId)
        ? current.filter((id) => id !== memberId)
        : [...current, memberId]
    )
  }

  function applyTipPercent(percent: number) {
    const amountCents = tipCentsFromPercent(split.itemSubtotalCents, percent)
    setPayload((prev) => ({
      ...prev,
      tip: manualTip(amountCents, percent),
    }))
  }

  function applyCustomTip() {
    const amountCents = atmDigitsToCents(customTip, fd)
    if (amountCents <= 0) return
    setPayload((prev) => ({ ...prev, tip: manualTip(amountCents) }))
    setCustomTip("")
  }

  function addFee() {
    const resolved = resolveManualFee({
      unit: feeUnit,
      amountDigits: feeAmount,
      percentText: feePercent,
      fractionDigits: fd,
      itemSubtotalCents: split.itemSubtotalCents,
    })
    const name = feeName.trim() || "Service"
    if (!resolved) return
    setPayload((prev) => ({
      ...prev,
      adjustments: [
        ...prev.adjustments,
        {
          id: crypto.randomUUID(),
          kind: "FEE",
          name,
          amountCents: resolved.amountCents,
          percent: resolved.percent,
          allocate: "BY_ITEMS",
          source: "MANUAL",
          confidence: null,
        },
      ],
    }))
    setFeeName("")
    setFeeAmount("")
    setFeePercent("")
    setFeeUnit("amount")
    setShowFee(false)
  }

  function forcePrintedTotal() {
    const without = computedTotalWithoutPrintedForce(payload)
    setPayload((prev) => ({
      ...prev,
      adjustments: withForcedPrintedTotal(
        prev.adjustments,
        without,
        prev.notedTotalCents,
        crypto.randomUUID()
      ),
    }))
  }

  const payableItems = payableBillItems(payload.items)
  const unassignedCount = payableItems.filter(
    (item) => item.split.mode === "UNASSIGNED"
  ).length

  return (
    <>
      <section aria-labelledby="items-heading">
        <div className="flex items-baseline justify-between gap-3">
          <h2
            id="items-heading"
            className="text-[13px] font-medium text-muted-foreground"
          >
            Items
          </h2>
          {unassignedCount > 0 &&
          !readOnly &&
          members.some((member) => member.id === selfMemberId) ? (
            <button
              type="button"
              className="text-action text-[15px]"
              onClick={() =>
                setPayload((prev) => ({
                  ...prev,
                  items: assignRestToMember(
                    payableBillItems(prev.items),
                    selfMemberId
                  ),
                }))
              }
            >
              Assign rest to me
            </button>
          ) : payableItems.length > 0 ? (
            <p className="text-[13px] text-muted-foreground">
              {payableItems.length}{" "}
              {payableItems.length === 1 ? "item" : "items"}
            </p>
          ) : null}
        </div>
        {payableItems.length > 0 ? (
          <ul className="group-list mt-3">
            {payableItems.map((item) => (
              <ItemCard
                key={item.id}
                item={item}
                members={members}
                currency={currency}
                nameById={nameById}
                readOnly={readOnly}
                onOpen={() => setSelectedItemId(item.id)}
                onToggle={(memberId) => toggleItemMember(item, memberId)}
                onEveryone={() =>
                  setItemSplit(
                    item.id,
                    members.map((member) => member.id)
                  )
                }
              />
            ))}
          </ul>
        ) : null}

        {readOnly ? null : payableItems.length > 0 && !addingItem ? (
          <Button
            type="button"
            variant="secondary"
            className="btn-tint mt-2.5 w-full"
            onClick={() => {
              setAddingItem(true)
              window.setTimeout(() => itemNameRef.current?.focus(), 0)
            }}
          >
            <HugeiconsIcon icon={Add01Icon} size={16} strokeWidth={2} />
            Add an item
          </Button>
        ) : (
          <form
            className="surface mt-2.5 flex flex-col gap-3 p-3.5"
            onSubmit={(event) => {
              event.preventDefault()
              addManualItem()
            }}
          >
            <div className="grid gap-1.5">
              <Label htmlFor="new-item-name">Item</Label>
              <Input
                ref={itemNameRef}
                id="new-item-name"
                value={newName}
                onChange={(event) => setNewName(event.target.value)}
                placeholder="Pizza Margherita"
                autoComplete="off"
                enterKeyHint="next"
              />
            </div>
            <div className="grid grid-cols-[auto_1fr] items-end gap-2.5">
              <div className="grid gap-1.5">
                <Label htmlFor="new-item-qty">Qty</Label>
                <div className="flex h-(--control-height) items-center rounded-xl border border-border bg-card">
                  <button
                    type="button"
                    className="stepper-hit h-full w-10 rounded-l-xl"
                    onClick={() => setNewQty((value) => Math.max(1, value - 1))}
                    disabled={newQty <= 1}
                    aria-label="One fewer"
                  >
                    <HugeiconsIcon
                      icon={MinusSignIcon}
                      size={16}
                      strokeWidth={2}
                    />
                  </button>
                  <input
                    id="new-item-qty"
                    inputMode="numeric"
                    value={String(newQty)}
                    onChange={(event) =>
                      setNewQty(
                        Math.max(
                          1,
                          Number.parseInt(event.target.value, 10) || 1
                        )
                      )
                    }
                    onFocus={(event) => event.target.select()}
                    className="w-7 bg-transparent text-center text-base font-semibold tabular-nums outline-none"
                  />
                  <button
                    type="button"
                    className="stepper-hit h-full w-10 rounded-r-xl"
                    onClick={() => setNewQty((value) => value + 1)}
                    aria-label="One more"
                  >
                    <HugeiconsIcon icon={Add01Icon} size={16} strokeWidth={2} />
                  </button>
                </div>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="new-item-amount">Price</Label>
                <Input
                  id="new-item-amount"
                  inputMode="numeric"
                  enterKeyHint="done"
                  value={formatAtmAmountInput(newAmount, fd)}
                  onChange={(event) =>
                    setNewAmount(atmDigitsFromInput(event.target.value))
                  }
                  onFocus={(event) => event.target.select()}
                  placeholder={formatAtmAmount("", fd)}
                  className="text-right tabular-nums"
                />
              </div>
            </div>
            {newQty > 1 && atmDigitsToCents(newAmount, fd) > 0 ? (
              <p className="text-[13px] text-muted-foreground">
                {formatMoney(
                  lineAmountCents(atmDigitsToCents(newAmount, fd), newQty),
                  currency
                )}{" "}
                on the bill
              </p>
            ) : null}
            <Button
              type="submit"
              variant="secondary"
              className="btn-tint w-full"
              disabled={!newName.trim() || atmDigitsToCents(newAmount, fd) <= 0}
            >
              <HugeiconsIcon icon={Add01Icon} size={16} strokeWidth={2} />
              Add item
            </Button>
          </form>
        )}
      </section>

      {readOnly &&
      payload.adjustments.length === 0 &&
      payload.tip.amountCents === 0 ? null : (
        <section
          aria-labelledby="extras-heading"
          className="flex flex-col gap-2.5"
        >
          <h2
            id="extras-heading"
            className="text-[13px] font-medium text-muted-foreground"
          >
            Tip and fees
          </h2>
          {payload.adjustments.length > 0 ? (
            <ul className="group-list">
              {payload.adjustments.map((adjustment) => (
                <li
                  key={adjustment.id}
                  className={cn("group-row", "justify-between pr-1")}
                >
                  <span className="text-[15px]">
                    {adjustment.name}
                    {adjustment.percent != null ? (
                      <span className="text-muted-foreground">
                        {" "}
                        · {adjustment.percent}%
                      </span>
                    ) : null}
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="text-[15px] tabular-nums">
                      {formatMoney(adjustment.amountCents, currency)}
                    </span>
                    {readOnly ? null : (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Remove ${adjustment.name}`}
                        onClick={() =>
                          setPayload((prev) => ({
                            ...prev,
                            adjustments: prev.adjustments.filter(
                              (entry) => entry.id !== adjustment.id
                            ),
                          }))
                        }
                      >
                        <HugeiconsIcon
                          icon={Delete02Icon}
                          size={16}
                          strokeWidth={2}
                        />
                      </Button>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}

          {showTipChips && !readOnly ? (
            <div className="surface flex flex-col gap-3 p-3.5">
              <div>
                <Label htmlFor="custom-tip">Add tip</Label>
                <p className="mt-1 text-[13px] leading-snug text-muted-foreground">
                  Only if the ticket didn&apos;t include one.
                </p>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {[10, 15].map((percent) => (
                  <Button
                    key={percent}
                    type="button"
                    variant="secondary"
                    className="btn-tint rounded-xl"
                    onClick={() => applyTipPercent(percent)}
                  >
                    {percent}%
                  </Button>
                ))}
                <Input
                  id="custom-tip"
                  inputMode="numeric"
                  value={formatAtmAmountInput(customTip, fd)}
                  onChange={(event) =>
                    setCustomTip(atmDigitsFromInput(event.target.value))
                  }
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault()
                      applyCustomTip()
                    }
                  }}
                  onBlur={applyCustomTip}
                  placeholder={formatAtmAmount("", fd)}
                  aria-label="Custom tip amount"
                  className="text-center tabular-nums"
                />
              </div>
            </div>
          ) : payload.tip.amountCents > 0 ? (
            <div className="group-list flex min-h-11 items-center justify-between gap-3 pr-1 pl-4">
              <p className="text-[15px]">
                Tip
                <span className="text-muted-foreground">
                  {payload.tip.source === "TICKET"
                    ? " · on ticket"
                    : " · added"}
                </span>
              </p>
              <span className="flex items-center gap-1">
                <span className="text-[15px] font-semibold tabular-nums">
                  {formatMoney(payload.tip.amountCents, currency)}
                </span>
                {payload.tip.source === "TICKET" || readOnly ? null : (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Remove tip"
                    onClick={() =>
                      setPayload((prev) => ({ ...prev, tip: manualTip(0) }))
                    }
                  >
                    <HugeiconsIcon
                      icon={Delete02Icon}
                      size={16}
                      strokeWidth={2}
                    />
                  </Button>
                )}
              </span>
            </div>
          ) : null}

          {readOnly ? null : showFee ? (
            <form
              className="surface flex flex-col gap-3 p-3.5"
              onSubmit={(event) => {
                event.preventDefault()
                addFee()
              }}
            >
              <Label htmlFor="fee-name">Add fee</Label>
              <Input
                id="fee-name"
                value={feeName}
                onChange={(event) => setFeeName(event.target.value)}
                placeholder="Service"
                autoComplete="off"
              />
              <div className="flex gap-2">
                <div
                  role="group"
                  aria-label="Fee as amount or percent"
                  className="flex h-(--control-height) shrink-0 rounded-xl bg-muted p-0.5"
                >
                  <button
                    type="button"
                    aria-pressed={feeUnit === "amount"}
                    aria-label="Fee as amount"
                    className={cn(
                      "min-w-11 rounded-lg px-3 text-sm font-semibold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      feeUnit === "amount"
                        ? "bg-primary text-primary-foreground hover:bg-primary/90"
                        : "text-muted-foreground hover:bg-card hover:text-foreground"
                    )}
                    onClick={() => setFeeUnit("amount")}
                  >
                    $
                  </button>
                  <button
                    type="button"
                    aria-pressed={feeUnit === "percent"}
                    aria-label="Fee as percent"
                    className={cn(
                      "min-w-11 rounded-lg px-3 text-sm font-semibold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      feeUnit === "percent"
                        ? "bg-primary text-primary-foreground hover:bg-primary/90"
                        : "text-muted-foreground hover:bg-card hover:text-foreground"
                    )}
                    onClick={() => setFeeUnit("percent")}
                  >
                    %
                  </button>
                </div>
                {feeUnit === "percent" ? (
                  <Input
                    id="fee-value"
                    inputMode="decimal"
                    value={feePercent}
                    onChange={(event) => setFeePercent(event.target.value)}
                    placeholder="10"
                    aria-label="Fee percent"
                    className="text-right tabular-nums"
                  />
                ) : (
                  <Input
                    id="fee-value"
                    inputMode="numeric"
                    value={formatAtmAmountInput(feeAmount, fd)}
                    onChange={(event) =>
                      setFeeAmount(atmDigitsFromInput(event.target.value))
                    }
                    placeholder={formatAtmAmount("", fd)}
                    aria-label="Fee amount"
                    className="text-right tabular-nums"
                  />
                )}
              </div>
              {feeUnit === "percent" && pendingFee ? (
                <p className="text-[13px] text-muted-foreground">
                  Adds {formatMoney(pendingFee.amountCents, currency)}
                </p>
              ) : null}
              <Button
                type="submit"
                variant="secondary"
                className="btn-tint w-full"
                disabled={!pendingFee}
              >
                Add fee
              </Button>
            </form>
          ) : (
            <Button
              type="button"
              variant="ghost"
              className="text-action h-auto self-start px-0"
              onClick={() => setShowFee(true)}
            >
              <HugeiconsIcon icon={Add01Icon} size={16} strokeWidth={2} />
              Add a fee or service charge
            </Button>
          )}
        </section>
      )}

      <Totals
        split={split}
        currency={currency}
        onForcePrinted={
          !readOnly && split.ocrDeltaCents != null && split.ocrDeltaCents !== 0
            ? forcePrintedTotal
            : undefined
        }
      />

      {members.length > 0 && payableItems.length > 0 ? (
        <section aria-labelledby="by-person-heading">
          <h2
            id="by-person-heading"
            className="text-[13px] font-medium text-muted-foreground"
          >
            By person
          </h2>
          <ul className="group-list mt-2.5">
            {members.map((member) => {
              const share = split.shares.find(
                (entry) => entry.memberId === member.id
              )
              return (
                <li key={member.id} className="group-row justify-between">
                  <span>{member.name}</span>
                  <OwingAmount
                    cents={share?.totalCents ?? 0}
                    currency={currency}
                  />
                </li>
              )
            })}
          </ul>
        </section>
      ) : null}

      <ItemSplitSheet
        item={selectedItem}
        members={members}
        currency={currency}
        previousItem={previousItem}
        readOnly={readOnly}
        open={selectedItem != null}
        onOpenChange={(open) => {
          if (!open) setSelectedItemId(null)
        }}
        onSave={(next) => {
          setPayload((prev) => ({
            ...prev,
            items: prev.items.map((item) =>
              item.id === next.id ? next : item
            ),
          }))
        }}
        onSplitLine={(item) => {
          const [a, b] = splitLineItem(
            item,
            crypto.randomUUID(),
            crypto.randomUUID()
          )
          setPayload((prev) => ({
            ...prev,
            items: prev.items.flatMap((entry) =>
              entry.id === item.id ? [a, b] : [entry]
            ),
          }))
        }}
      />
    </>
  )
}

function ItemCard({
  item,
  members,
  currency,
  nameById,
  readOnly = false,
  onOpen,
  onToggle,
  onEveryone,
}: {
  item: LineItem
  members: RoomMemberDto[]
  currency: string
  nameById: Map<string, string>
  readOnly?: boolean
  onOpen: () => void
  onToggle: (memberId: string) => void
  onEveryone: () => void
}) {
  const unassigned = item.split.mode === "UNASSIGNED"
  const inlineEditable = item.split.mode === "EQUAL" || unassigned
  const selected = new Set(
    item.split.mode === "EQUAL" ? item.split.memberIds : []
  )
  const everyone = members.length > 1 && selected.size === members.length
  const lineShares = splitLineItemShares(item)
  const perPerson = [...lineShares.shares.values()]
  const evenShare =
    perPerson.length > 0 && perPerson.every((cents) => cents === perPerson[0])

  // The chips already say who; the row only adds what the chips can't:
  // a missing owner, or what each person pays when it is shared.
  let summary: string | null
  if (unassigned) {
    summary = "Who had this?"
  } else if (item.split.mode === "EQUAL" && perPerson.length <= 1) {
    summary = null
  } else if (item.split.mode === "EQUAL" && evenShare) {
    summary = `${formatMoney(perPerson[0], currency)} each`
  } else if (item.split.mode === "EQUAL") {
    summary = `About ${formatMoney(Math.round(item.amountCents / perPerson.length), currency)} each`
  } else {
    summary = itemSplitSummary(item, nameById)
  }

  return (
    <li className={cn("item-row", unassigned && "item-row-unassigned")}>
      <button type="button" onClick={onOpen} className="item-row-main">
        <span className="min-w-0">
          <LineQtyName
            name={item.name}
            quantity={item.quantity}
            nameClassName="truncate text-[15px] font-semibold"
          >
            {summary ? (
              <span
                className={cn(
                  "block text-[13px]",
                  unassigned
                    ? "font-medium text-destructive"
                    : "text-muted-foreground"
                )}
              >
                {summary}
              </span>
            ) : null}
          </LineQtyName>
        </span>
        <span className="shrink-0 text-[15px] font-semibold tabular-nums">
          {formatMoney(item.amountCents, currency)}
        </span>
      </button>
      {members.length > 0 ? (
        inlineEditable ? (
          <ChipRow role="group" aria-label="Who shared this">
            {readOnly ? null : members.length > 1 ? (
              <EveryoneChip pressed={everyone} onClick={onEveryone} />
            ) : null}
            {members.map((member) =>
              readOnly ? (
                <span
                  key={member.id}
                  className="person-chip"
                  aria-pressed={selected.has(member.id)}
                >
                  {member.name}
                </span>
              ) : (
                <button
                  key={member.id}
                  type="button"
                  className="person-chip"
                  aria-pressed={selected.has(member.id)}
                  onClick={() => onToggle(member.id)}
                >
                  {member.name}
                </button>
              )
            )}
          </ChipRow>
        ) : (
          <ChipRow>
            {readOnly ? (
              <span className="person-chip person-chip-ghost">
                Custom split
              </span>
            ) : (
              <button
                type="button"
                className="person-chip person-chip-ghost"
                onClick={onOpen}
              >
                Custom split · edit
              </button>
            )}
          </ChipRow>
        )
      ) : null}
    </li>
  )
}

function Totals({
  split,
  currency,
  onForcePrinted,
}: {
  split: ReturnType<typeof computeDinnerSplit>
  currency: string
  onForcePrinted?: () => void
}) {
  return (
    <div className="surface flex flex-col gap-1.5 p-4 text-[15px]">
      <div className="flex justify-between">
        <span className="text-muted-foreground">Subtotal</span>
        <span className="tabular-nums">
          {formatMoney(split.itemSubtotalCents, currency)}
        </span>
      </div>
      {split.adjustmentTotalCents !== 0 ? (
        <div className="flex justify-between">
          <span className="text-muted-foreground">Fees</span>
          <span className="tabular-nums">
            {formatMoney(split.adjustmentTotalCents, currency)}
          </span>
        </div>
      ) : null}
      {split.tipCents > 0 ? (
        <div className="flex justify-between">
          <span className="text-muted-foreground">Tip</span>
          <span className="tabular-nums">
            {formatMoney(split.tipCents, currency)}
          </span>
        </div>
      ) : null}
      <div className="mt-1 flex justify-between border-t border-border/70 pt-2.5 text-[17px] font-semibold">
        <span>Total</span>
        <span className="tabular-nums">
          {formatMoney(split.totalCents, currency)}
        </span>
      </div>
      {split.residualCents > 0 ? (
        <p className={cn("text-xs font-medium text-destructive")}>
          Unassigned {formatMoney(split.residualCents, currency)}
        </p>
      ) : null}
      {split.ocrDeltaCents != null && split.ocrDeltaCents !== 0 ? (
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs text-destructive">
            Printed total differs by{" "}
            {formatMoney(Math.abs(split.ocrDeltaCents), currency)}
          </p>
          {onForcePrinted ? (
            <button
              type="button"
              className="text-action min-h-8 text-xs"
              onClick={onForcePrinted}
            >
              Use printed total
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
