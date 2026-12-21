import { addMonths, formatDay, stayOverlapsMonth } from "@/lib/house-month"
import type {
  RecurringOccurrenceDto,
  RecurringTemplateDto,
} from "@/lib/house-types"
import {
  computeNetsWithSettlements,
  formatMoney,
  simplifyTransfers,
} from "@/lib/settle"
import type { BalanceLine, Transfer } from "@/lib/settle"

export type HouseLedgerMember = {
  id: string
  name: string
  isGuest?: boolean
  joinedOn?: string | null
  leftOn?: string | null
}

export type HouseLedgerExpense = {
  paidById: string
  periodMonth: string | null
  createdAt?: string
  isPersonal?: boolean
  shares: Array<{ memberId: string; amountCents: number }>
}

export type HouseLedgerSettlement = {
  fromMemberId: string
  toMemberId: string
  amountCents: number
  createdAt: string
}

export type MonthBreakdownRow = {
  periodMonth: string
  yourShareCents: number
  youPaidCents: number
  paymentsCents: number
  monthNetCents: number
  runningCents: number
}

export type DueThisMonthItem = {
  templateId: string
  title: string
  category: string
  kind: "FIXED" | "VARIABLE"
  amountCents: number | null
  periodMonth: string
  dueDay: number
  paidById: string
  splitMode: string
}

/** Housemates whose stay touches the period month. Guests stay out unless added by hand. */
export function defaultParticipants<T extends HouseLedgerMember>(
  members: T[],
  periodMonth: string
): T[] {
  return members.filter(
    (member) =>
      !member.isGuest &&
      stayOverlapsMonth(
        { joinedOn: member.joinedOn ?? null, leftOn: member.leftOn ?? null },
        periodMonth
      )
  )
}

export function memberHasHouseLedger(
  memberId: string,
  input: {
    expenses: Array<{
      paidById: string
      shares: Array<{ memberId: string }>
    }>
    settlements: Array<{ fromMemberId: string; toMemberId: string }>
    templates?: Array<{
      paidById: string
      shares: Array<{ memberId: string }>
    }>
  }
): boolean {
  if (
    input.expenses.some(
      (expense) =>
        expense.paidById === memberId ||
        expense.shares.some((share) => share.memberId === memberId)
    )
  ) {
    return true
  }
  if (
    input.settlements.some(
      (settlement) =>
        settlement.fromMemberId === memberId ||
        settlement.toMemberId === memberId
    )
  ) {
    return true
  }
  if (
    input.templates?.some(
      (template) =>
        template.paidById === memberId ||
        template.shares.some((share) => share.memberId === memberId)
    )
  ) {
    return true
  }
  return false
}

export function houseNets(
  members: Array<{ id: string; name: string }>,
  expenses: HouseLedgerExpense[],
  settlements: HouseLedgerSettlement[]
): BalanceLine[] {
  return computeNetsWithSettlements(
    members,
    expenses
      .filter((expense) => !expense.isPersonal)
      .map((expense) => ({
        paidById: expense.paidById,
        shares: expense.shares.map((share) => ({
          memberId: share.memberId,
          amountCents: share.amountCents,
        })),
      })),
    settlements.map((settlement) => ({
      fromMemberId: settlement.fromMemberId,
      toMemberId: settlement.toMemberId,
      amountCents: settlement.amountCents,
    }))
  )
}

export function houseTransfers(
  members: Array<{ id: string; name: string }>,
  expenses: HouseLedgerExpense[],
  settlements: HouseLedgerSettlement[]
): Transfer[] {
  return simplifyTransfers(houseNets(members, expenses, settlements))
}

export function houseNetForMember(
  members: Array<{ id: string; name: string }>,
  expenses: HouseLedgerExpense[],
  settlements: HouseLedgerSettlement[],
  memberId: string
): number {
  return (
    houseNets(members, expenses, settlements).find(
      (row) => row.memberId === memberId
    )?.netCents ?? 0
  )
}

/** Ledger rows as stored on Room — enough to compute a home-row balance. */
export function houseNetFromRows(
  members: Array<{ id: string; name: string }>,
  expenses: Array<{
    paidById: string
    isPersonal?: boolean
    shares: Array<{ memberId: string; amountCents: number }>
  }>,
  settlements: Array<{
    fromMemberId: string
    toMemberId: string
    amountCents: number
  }>,
  memberId: string
): number {
  return houseNetForMember(
    members,
    expenses.map((expense) => ({
      paidById: expense.paidById,
      periodMonth: null,
      isPersonal: expense.isPersonal,
      shares: expense.shares,
    })),
    settlements.map((settlement) => ({
      fromMemberId: settlement.fromMemberId,
      toMemberId: settlement.toMemberId,
      amountCents: settlement.amountCents,
      createdAt: "",
    })),
    memberId
  )
}

export function houseBalanceCopy(
  name: string,
  netCents: number,
  currency: string
): string {
  if (netCents < 0) return `${name} owes ${formatMoney(-netCents, currency)}`
  if (netCents > 0) {
    return `${name} gets back ${formatMoney(netCents, currency)}`
  }
  return `${name} is square`
}

/** Home `/` house row, shorter than the in-house hero. */
export function houseRowBalanceCopy(
  netCents: number,
  currency: string
): string {
  if (netCents < 0) return `You owe ${formatMoney(-netCents, currency)}`
  if (netCents > 0) return `You get back ${formatMoney(netCents, currency)}`
  return "Square"
}

export const HOUSE_ROW_SIGN_IN = "Sign in to see your balance"

export function viewerHeroCopy(
  netCents: number,
  currency: string,
  options: { guestWithoutCharges?: boolean } = {}
): string {
  if (options.guestWithoutCharges) return "You're not on any charges"
  if (netCents < 0) return `You owe ${formatMoney(-netCents, currency)}`
  if (netCents > 0) return `You get back ${formatMoney(netCents, currency)}`
  return "You're square"
}

export function formatHouseTransfer(
  transfer: Transfer,
  currency: string
): string {
  return `${transfer.fromName} pays ${transfer.toName} ${formatMoney(transfer.amountCents, currency)}`
}

/** Note when a payment is larger than the suggested transfer. */
export function overpayNote(input: {
  actorId: string | null
  fromId: string
  fromName: string
  toId: string
  toName: string
  amountCents: number
  suggestedCents: number
  currency: string
}): string | null {
  const extra = input.amountCents - input.suggestedCents
  if (input.suggestedCents <= 0 || extra <= 0) return null
  const money = formatMoney(extra, input.currency)
  if (input.actorId === input.fromId) {
    return `${input.toName} will owe you ${money} after this`
  }
  if (input.actorId === input.toId) {
    return `You will owe ${input.fromName} ${money} after this`
  }
  return `${input.toName} will owe ${input.fromName} ${money} after this`
}

function monthOfIso(value: string): string {
  return value.slice(0, 7)
}

export function monthBreakdown(
  memberId: string,
  expenses: HouseLedgerExpense[],
  settlements: HouseLedgerSettlement[]
): MonthBreakdownRow[] {
  const months = new Map<
    string,
    { yourShareCents: number; youPaidCents: number; paymentsCents: number }
  >()

  function bucket(key: string) {
    const existing = months.get(key)
    if (existing) return existing
    const next = { yourShareCents: 0, youPaidCents: 0, paymentsCents: 0 }
    months.set(key, next)
    return next
  }

  for (const expense of expenses) {
    if (expense.isPersonal) continue
    const key = expense.periodMonth ?? monthOfIso(expense.createdAt ?? "")
    if (!/^\d{4}-\d{2}$/.test(key)) continue
    const row = bucket(key)
    const share = expense.shares.find((item) => item.memberId === memberId)
    if (share) row.yourShareCents += share.amountCents
    if (expense.paidById === memberId) {
      row.youPaidCents += expense.shares.reduce(
        (sum, item) => sum + item.amountCents,
        0
      )
    }
  }

  for (const settlement of settlements) {
    const key = monthOfIso(settlement.createdAt)
    if (!/^\d{4}-\d{2}$/.test(key)) continue
    if (
      settlement.fromMemberId !== memberId &&
      settlement.toMemberId !== memberId
    ) {
      continue
    }
    const row = bucket(key)
    if (settlement.fromMemberId === memberId) {
      row.paymentsCents += settlement.amountCents
    } else {
      row.paymentsCents -= settlement.amountCents
    }
  }

  const keys = [...months.keys()].sort()
  let running = 0
  const rows: MonthBreakdownRow[] = keys.map((periodMonth) => {
    const row = months.get(periodMonth)!
    const monthNetCents =
      row.youPaidCents - row.yourShareCents + row.paymentsCents
    running += monthNetCents
    return {
      periodMonth,
      yourShareCents: row.yourShareCents,
      youPaidCents: row.youPaidCents,
      paymentsCents: row.paymentsCents,
      monthNetCents,
      runningCents: running,
    }
  })
  return rows.reverse()
}

export type HouseChargePart = {
  expenseId: string
  title: string
  /** Who paid the charge. */
  paidById: string
  /** The others' parts when you paid it, your own part when you didn't. */
  totalCents: number
  /** Still open after payments. */
  leftCents: number
}

export type HouseNetExplanation = {
  /** Charges you paid that others still owe you for. */
  youCovered: HouseChargePart[]
  /** Charges others paid that you still owe for. */
  coveredForYou: HouseChargePart[]
  settled: HouseChargePart[]
  /** Payments beyond every open charge: positive when you paid ahead. */
  aheadCents: number
}

type OpenPart = { memberId: string; leftCents: number }

/** Each payment covers that person's oldest parts, then anyone's. */
function coverOldestFirst(
  parts: OpenPart[],
  payments: Array<{ memberId: string; amountCents: number }>
): number {
  function take(from: OpenPart[], amountCents: number): number {
    let left = amountCents
    for (const part of from) {
      const used = Math.min(part.leftCents, left)
      part.leftCents -= used
      left -= used
    }
    return left
  }
  let rest = 0
  for (const payment of payments) {
    rest += take(
      parts.filter((part) => part.memberId === payment.memberId),
      payment.amountCents
    )
  }
  return take(parts, rest)
}

/**
 * The open charges behind one member's net. Payments don't say which charge
 * they are for, so everything up to the last time a payment left this member
 * square counts as settled, and later payments cover the oldest charges first.
 * Always adds up: youCovered − coveredForYou + aheadCents = net.
 */
export function explainHouseNet(
  memberId: string,
  expenses: Array<
    HouseLedgerExpense & { id: string; title: string; createdAt: string }
  >,
  settlements: HouseLedgerSettlement[]
): HouseNetExplanation {
  const charges = expenses
    .filter((expense) => !expense.isPersonal)
    .map((expense) => {
      const mine = expense.paidById === memberId
      const parts: OpenPart[] = expense.shares
        .filter((share) => (share.memberId === memberId) !== mine)
        .map((share) => ({
          memberId: mine ? share.memberId : expense.paidById,
          leftCents: share.amountCents,
        }))
      const totalCents = parts.reduce((sum, part) => sum + part.leftCents, 0)
      return { expense, mine, parts, totalCents }
    })
    .filter((charge) => charge.totalCents > 0)
    .sort((a, b) => a.expense.createdAt.localeCompare(b.expense.createdAt))
  const payments = settlements
    .filter(
      (row) => row.fromMemberId === memberId || row.toMemberId === memberId
    )
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))

  let running = 0
  let seen = 0
  let settledCharges = 0
  let settledPayments = 0
  payments.forEach((payment, index) => {
    while (
      seen < charges.length &&
      charges[seen].expense.createdAt <= payment.createdAt
    ) {
      const charge = charges[seen]
      running += charge.mine ? charge.totalCents : -charge.totalCents
      seen += 1
    }
    running +=
      payment.fromMemberId === memberId
        ? payment.amountCents
        : -payment.amountCents
    if (running === 0) {
      settledCharges = seen
      settledPayments = index + 1
    }
  })

  for (const charge of charges.slice(0, settledCharges)) {
    for (const part of charge.parts) part.leftCents = 0
  }
  const open = charges.slice(settledCharges)
  const recent = payments.slice(settledPayments)
  const receivedAhead = coverOldestFirst(
    open.filter((charge) => charge.mine).flatMap((charge) => charge.parts),
    recent
      .filter((row) => row.toMemberId === memberId)
      .map((row) => ({
        memberId: row.fromMemberId,
        amountCents: row.amountCents,
      }))
  )
  const paidAhead = coverOldestFirst(
    open.filter((charge) => !charge.mine).flatMap((charge) => charge.parts),
    recent
      .filter((row) => row.fromMemberId === memberId)
      .map((row) => ({
        memberId: row.toMemberId,
        amountCents: row.amountCents,
      }))
  )

  const rows: HouseChargePart[] = charges
    .map(({ expense, parts, totalCents }) => ({
      expenseId: expense.id,
      title: expense.title,
      paidById: expense.paidById,
      totalCents,
      leftCents: parts.reduce((sum, part) => sum + part.leftCents, 0),
    }))
    .reverse()
  const unpaid = rows.filter((row) => row.leftCents > 0)
  return {
    youCovered: unpaid.filter((row) => row.paidById === memberId),
    coveredForYou: unpaid.filter((row) => row.paidById !== memberId),
    settled: rows.filter((row) => row.leftCents === 0),
    aheadCents: paidAhead - receivedAhead,
  }
}

export function dueThisMonth(
  templates: RecurringTemplateDto[],
  occurrences: RecurringOccurrenceDto[],
  nowMonth: string
): DueThisMonthItem[] {
  const handled = new Set(
    occurrences.map((row) => `${row.templateId}:${row.periodMonth}`)
  )
  const windowStart = addMonths(nowMonth, -2)
  const items: DueThisMonthItem[] = []

  for (const template of templates) {
    if (template.archivedAt) continue
    if (template.startMonth > nowMonth) continue
    let cursor =
      template.startMonth > windowStart ? template.startMonth : windowStart
    while (cursor <= nowMonth) {
      if (!handled.has(`${template.id}:${cursor}`)) {
        items.push({
          templateId: template.id,
          title: template.title,
          category: template.category,
          kind: template.kind,
          amountCents: template.amountCents,
          periodMonth: cursor,
          dueDay: template.dueDay,
          paidById: template.paidById,
          splitMode: template.splitMode,
        })
      }
      cursor = addMonths(cursor, 1)
    }
  }

  items.sort((a, b) => {
    if (a.periodMonth !== b.periodMonth) {
      return a.periodMonth.localeCompare(b.periodMonth)
    }
    if (a.dueDay !== b.dueDay) return a.dueDay - b.dueDay
    return a.title.localeCompare(b.title)
  })
  return items
}

export function houseMemberOnCharges(
  memberId: string,
  expenses: Array<{ shares: Array<{ memberId: string }> }>
): boolean {
  return expenses.some((expense) =>
    expense.shares.some((share) => share.memberId === memberId)
  )
}

export function movedOutSubtitle(leftOn: string | null): string | null {
  if (!leftOn) return null
  return `Moved out ${formatDay(leftOn)}`
}
