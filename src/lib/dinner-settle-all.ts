import { dinnerBill } from "@/lib/dinner-bill"
import { parseRoomKind } from "@/lib/room-kind"
import {
  computeNetsWithSettlements,
  convertToBase,
  formatMoney,
  simplifyTransfers,
} from "@/lib/settle"
import type { Transfer } from "@/lib/settle"
import type { RoomDto } from "@/server/rooms"

export type DinnerSettleLine = {
  code: string
  name: string
  kind: "DINNER" | "TRIP"
  currency: string
  memberId: string
  oweCents: number
  owedCents: number
  payees: string[]
  payers: string[]
  outgoing: Transfer[]
  incoming: Transfer[]
}

export type CurrencyBucket = {
  currency: string
  oweCents: number
  owedCents: number
}

export type SettleAllCard = {
  dinnerCount: number
  buckets: CurrencyBucket[]
  payeeNames: string[]
  payerNames: string[]
  lines: DinnerSettleLine[]
}

const HIDDEN_KEY = "split:hidden-rooms"

function normalizeCode(code: string): string {
  return code.trim().toUpperCase()
}

function uniqueNames(names: readonly string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const name of names) {
    const trimmed = name.trim()
    if (!trimmed || seen.has(trimmed)) continue
    seen.add(trimmed)
    out.push(trimmed)
  }
  return out
}

/** "Walter", "Walter and Ana", "Walter, Ana, and Ben". */
export function joinPersonNames(names: readonly string[]): string {
  const unique = uniqueNames(names)
  if (unique.length === 0) return ""
  if (unique.length === 1) return unique[0] ?? ""
  if (unique.length === 2) return `${unique[0]} and ${unique[1]}`
  return `${unique.slice(0, -1).join(", ")} and ${unique[unique.length - 1]}`
}

/**
 * Guest hide from PR #37 (`split:hidden-rooms`). Signed-in hides are merged
 * into that key on home; this reader is the source of truth on the device.
 */
export function readHiddenDinnerCodes(extra: readonly string[] = []): string[] {
  const fromExtra = extra.map(normalizeCode).filter(Boolean)
  if (typeof window === "undefined") {
    return Array.from(new Set(fromExtra))
  }
  try {
    const raw = window.localStorage.getItem(HIDDEN_KEY)
    if (!raw) return Array.from(new Set(fromExtra))
    const parsed: unknown = JSON.parse(raw)
    const stored = Array.isArray(parsed)
      ? parsed
          .filter((value): value is string => typeof value === "string")
          .map(normalizeCode)
          .filter(Boolean)
      : []
    return Array.from(new Set([...fromExtra, ...stored]))
  } catch {
    return Array.from(new Set(fromExtra))
  }
}

/** Recent bills and trips plus Yours, minus houses and hidden rooms. */
export function candidateDinnerCodes(input: {
  recent: ReadonlyArray<{ code: string; kind?: string }>
  yours: ReadonlyArray<{ code: string; kind: string }>
  hidden: readonly string[]
}): string[] {
  const hidden = new Set(input.hidden.map(normalizeCode).filter(Boolean))
  const out: string[] = []
  const seen = new Set<string>()
  for (const row of [...input.recent, ...input.yours]) {
    const kind = parseRoomKind(row.kind ?? "")
    if (kind !== "DINNER" && kind !== "TRIP") continue
    const code = normalizeCode(row.code)
    if (!code || seen.has(code) || hidden.has(code)) continue
    seen.add(code)
    out.push(code)
  }
  return out
}

export function dinnerTransfers(
  room: Pick<RoomDto, "members" | "expenses" | "settlements">
): Transfer[] {
  const nets = computeNetsWithSettlements(
    room.members,
    room.expenses
      .filter((expense) => !expense.isPersonal)
      .map((expense) => ({
        paidById: expense.paidById,
        shares: expense.shares.map((share) => ({
          memberId: share.memberId,
          amountCents: share.amountCents,
        })),
      })),
    room.settlements.map((settlement) => ({
      fromMemberId: settlement.fromMemberId,
      toMemberId: settlement.toMemberId,
      amountCents: settlement.amountCents,
    }))
  )
  return simplifyTransfers(nets)
}

/** Minimum transfers left in a trip or bill, in the room's base currency. */
export function roomTransfers(
  room: Pick<
    RoomDto,
    | "members"
    | "expenses"
    | "settlements"
    | "currency"
    | "fxRates"
    | "fxAdjustmentBps"
  >
): Transfer[] {
  const toBase = (cents: number, currency: string) =>
    convertToBase(
      cents,
      currency,
      room.currency,
      room.fxRates,
      room.fxAdjustmentBps
    )
  const nets = computeNetsWithSettlements(
    room.members,
    room.expenses
      .filter((expense) => !expense.isPersonal)
      .map((expense) => ({
        paidById: expense.paidById,
        shares: expense.shares.map((share) => ({
          memberId: share.memberId,
          amountCents: toBase(share.amountCents, expense.currency),
        })),
      })),
    room.settlements.map((settlement) => ({
      fromMemberId: settlement.fromMemberId,
      toMemberId: settlement.toMemberId,
      amountCents: toBase(settlement.amountCents, settlement.currency),
    }))
  )
  return simplifyTransfers(nets)
}

/** What this seat still owes or gets back in a bill or trip, if anything. */
export function dinnerSettleLine(
  room: RoomDto,
  memberId: string
): DinnerSettleLine | null {
  const kind = parseRoomKind(room.kind)
  if (kind !== "DINNER" && kind !== "TRIP") return null
  if (!room.members.some((member) => member.id === memberId)) return null
  if (kind === "DINNER") {
    // A bill counts once its ticket is confirmed.
    const bill = dinnerBill(room.checks)
    if (!bill || bill.status !== "CONFIRMED") return null
  }

  const transfers = kind === "TRIP" ? roomTransfers(room) : dinnerTransfers(room)
  const mine = transfers.filter(
    (transfer) => transfer.fromId === memberId || transfer.toId === memberId
  )
  const outgoing = mine.filter((transfer) => transfer.fromId === memberId)
  const incoming = mine.filter((transfer) => transfer.toId === memberId)
  const oweCents = outgoing.reduce(
    (sum, transfer) => sum + transfer.amountCents,
    0
  )
  const owedCents = incoming.reduce(
    (sum, transfer) => sum + transfer.amountCents,
    0
  )
  if (oweCents <= 0 && owedCents <= 0) return null

  return {
    code: room.code,
    name: room.name,
    kind,
    currency: room.currency,
    memberId,
    oweCents,
    owedCents,
    payees: uniqueNames(outgoing.map((transfer) => transfer.toName)),
    payers: uniqueNames(incoming.map((transfer) => transfer.fromName)),
    outgoing,
    incoming,
  }
}

export function buildSettleAllCard(
  lines: readonly DinnerSettleLine[]
): SettleAllCard | null {
  if (lines.length < 2) return null

  const bucketOrder: string[] = []
  const byCurrency = new Map<string, CurrencyBucket>()
  for (const line of lines) {
    let bucket = byCurrency.get(line.currency)
    if (!bucket) {
      bucket = { currency: line.currency, oweCents: 0, owedCents: 0 }
      byCurrency.set(line.currency, bucket)
      bucketOrder.push(line.currency)
    }
    bucket.oweCents += line.oweCents
    bucket.owedCents += line.owedCents
  }

  return {
    dinnerCount: lines.length,
    buckets: bucketOrder.map((currency) => byCurrency.get(currency)!),
    payeeNames: uniqueNames(lines.flatMap((line) => line.payees)),
    payerNames: uniqueNames(lines.flatMap((line) => line.payers)),
    lines: [...lines],
  }
}

export function amountWithCode(
  cents: number,
  currency: string,
  showCode: boolean
): string {
  const formatted = formatMoney(cents, currency)
  if (!showCode) return formatted
  if (formatted.includes(currency)) return formatted
  return `${formatted} ${currency}`
}

/** One line per currency (and per owe vs get-back). Never nets or FX-merges. */
export function formatSettleHeadlines(card: SettleAllCard): string[] {
  const showCode = card.buckets.length > 1
  const headlines: string[] = []
  for (const bucket of card.buckets) {
    if (bucket.oweCents > 0) {
      headlines.push(
        `You owe ${amountWithCode(bucket.oweCents, bucket.currency, showCode)}`
      )
    }
    if (bucket.owedCents > 0) {
      headlines.push(
        `You get back ${amountWithCode(bucket.owedCents, bucket.currency, showCode)}`
      )
    }
  }
  return headlines
}

/** Sheet subtitle: "2 bills · 1 trip". The sections below name who pays whom. */
export function formatSettleDetail(card: SettleAllCard): string {
  const bills = card.lines.filter((line) => line.kind === "DINNER").length
  const trips = card.lines.length - bills
  const parts: string[] = []
  if (bills > 0) parts.push(`${bills} ${bills === 1 ? "bill" : "bills"}`)
  if (trips > 0) parts.push(`${trips} ${trips === 1 ? "trip" : "trips"}`)
  return parts.join(" · ")
}

export function formatLineAmount(line: DinnerSettleLine): string {
  if (line.oweCents > 0) {
    return formatMoney(line.oweCents, line.currency)
  }
  return formatMoney(line.owedCents, line.currency)
}

export function formatLinePayHint(line: DinnerSettleLine): string {
  if (line.oweCents > 0 && line.payees.length > 0) {
    return `Pay ${joinPersonNames(line.payees)}`
  }
  if (line.payers.length > 0) {
    return `From ${joinPersonNames(line.payers)}`
  }
  return "Open settle"
}

export function outgoingSettleItems(lines: readonly DinnerSettleLine[]): Array<{
  code: string
  fromMemberId: string
  toMemberId: string
  amountCents: number
  currency: string
}> {
  return lines.flatMap((line) =>
    line.outgoing.map((transfer) => ({
      code: line.code,
      fromMemberId: transfer.fromId,
      toMemberId: transfer.toId,
      amountCents: transfer.amountCents,
      currency: line.currency,
    }))
  )
}

export function formatPayAllSummary(card: SettleAllCard): {
  sentence: string
  amountLabel: string
} | null {
  const items = outgoingSettleItems(card.lines)
  if (items.length === 0) return null
  const sentence =
    card.payeeNames.length > 0
      ? `You pay ${joinPersonNames(card.payeeNames)}`
      : formatSettleDetail(card)
  const showCode = card.buckets.length > 1
  const amounts = card.buckets
    .filter((bucket) => bucket.oweCents > 0)
    .map((bucket) => amountWithCode(bucket.oweCents, bucket.currency, showCode))
  return {
    sentence,
    amountLabel: amounts.join(" · "),
  }
}

export type ReceiveItem = {
  code: string
  fromMemberId: string
  toMemberId: string
  amountCents: number
  currency: string
}

export type ReceiveRow = {
  /** Stable per bill + payer; one tap marks this bill's share received. */
  key: string
  code: string
  billName: string
  amountCents: number
  currency: string
  items: ReceiveItem[]
}

export type ReceiveGroup = {
  /** Names are per bill, so one person across bills is matched by name. */
  key: string
  name: string
  rows: ReceiveRow[]
  buckets: Array<{ currency: string; cents: number }>
  items: ReceiveItem[]
}

/** What each person still owes you, one group per person, bills in order. */
export function incomingGroups(
  lines: readonly DinnerSettleLine[]
): ReceiveGroup[] {
  const order: string[] = []
  const byKey = new Map<string, ReceiveGroup>()
  for (const line of lines) {
    const rowsByPayer = new Map<string, ReceiveRow>()
    for (const transfer of line.incoming) {
      const name = transfer.fromName.trim()
      const key = name.toLocaleLowerCase()
      let group = byKey.get(key)
      if (!group) {
        group = { key, name, rows: [], buckets: [], items: [] }
        byKey.set(key, group)
        order.push(key)
      }
      const item: ReceiveItem = {
        code: line.code,
        fromMemberId: transfer.fromId,
        toMemberId: transfer.toId,
        amountCents: transfer.amountCents,
        currency: line.currency,
      }
      let row = rowsByPayer.get(key)
      if (!row) {
        row = {
          key: `${line.code}:${key}`,
          code: line.code,
          billName: line.name,
          amountCents: 0,
          currency: line.currency,
          items: [],
        }
        rowsByPayer.set(key, row)
        group.rows.push(row)
      }
      row.amountCents += transfer.amountCents
      row.items.push(item)
      group.items.push(item)
      const bucket = group.buckets.find((b) => b.currency === line.currency)
      if (bucket) bucket.cents += transfer.amountCents
      else
        group.buckets.push({
          currency: line.currency,
          cents: transfer.amountCents,
        })
    }
  }
  return order.map((key) => byKey.get(key)!)
}

/** "$27.29" or "$27.29 · Q40.00 GTQ" when a person owes in several currencies. */
export function formatGroupAmount(group: ReceiveGroup): string {
  const showCode = group.buckets.length > 1
  return group.buckets
    .map((bucket) => amountWithCode(bucket.cents, bucket.currency, showCode))
    .join(" · ")
}
