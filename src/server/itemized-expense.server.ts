import type { Prisma } from "@/generated/prisma/client"
import { computeDinnerSplit, expenseSharesFromDinner } from "@/lib/dinner-split"
import type { CheckPayloadInput } from "@/lib/schemas"

/**
 * An expense split item by item: the ticket decides the total and who owes
 * what. Throws when an item has no one yet, so the expense never lands with
 * part of the ticket unpaid.
 */
export function itemizedExpenseShares(
  payload: CheckPayloadInput,
  memberIds: ReadonlySet<string>
): {
  amountCents: number
  splitMode: "AMOUNT"
  splits: Array<{ memberId: string; amountCents: number }>
} {
  const split = computeDinnerSplit({
    items: payload.items,
    adjustments: payload.adjustments,
    tip: payload.tip,
    notedTotalCents: payload.notedTotalCents,
  })
  if (!split.canConfirm) {
    throw new Error(split.confirmBlockReason ?? "Assign every item first")
  }
  if (split.totalCents <= 0) {
    throw new Error("Add the items")
  }
  const splits = expenseSharesFromDinner(split)
  if (splits.length === 0) throw new Error("Nothing to split")
  for (const share of splits) {
    if (!memberIds.has(share.memberId)) {
      throw new Error("Someone on the ticket isn't in this group")
    }
  }
  return { amountCents: split.totalCents, splitMode: "AMOUNT", splits }
}

/**
 * Keep the ticket behind an expense in step with it. Null drops the ticket,
 * for an expense switched back to a plain split.
 */
export async function syncItemizedCheck(
  tx: Prisma.TransactionClient,
  input: {
    roomId: string
    expenseId: string
    title: string
    currency: string
    paidById: string
    payload: CheckPayloadInput | null
  }
): Promise<void> {
  if (!input.payload) {
    await tx.check.deleteMany({ where: { expenseId: input.expenseId } })
    return
  }
  const fields = {
    merchant: input.title.slice(0, 80),
    currency: input.currency,
    paidById: input.paidById,
    payload: input.payload,
    status: "CONFIRMED",
    isPrecuenta: false,
  }
  await tx.check.upsert({
    where: { expenseId: input.expenseId },
    create: { roomId: input.roomId, expenseId: input.expenseId, ...fields },
    update: fields,
  })
}
