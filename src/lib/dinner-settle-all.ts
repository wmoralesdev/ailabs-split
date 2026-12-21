import { dinnerBill } from "@/lib/dinner-bill"
import { parseRoomKind } from "@/lib/room-kind"
import type { RoomKind } from "@/lib/room-kind"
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
  kind: RoomKind
  currency: string
  memberId: string
  oweCents: number
  owedCents: number
  payees: string[]
  outgoing: Transfer[]
  incoming: Transfer[]
  /** Member id → the account behind the seat, for seats that have one. */
  accountKeys: ReadonlyMap<string, string>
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

/** Recent rooms plus Yours (bills, trips and houses), minus hidden ones. */
export function candidateRoomCodes(input: {
  recent: ReadonlyArray<{ code: string }>
  yours: ReadonlyArray<{ code: string }>
  hidden: readonly string[]
}): string[] {
  const hidden = new Set(input.hidden.map(normalizeCode).filter(Boolean))
  const out: string[] = []
  const seen = new Set<string>()
  for (const row of [...input.recent, ...input.yours]) {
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

/** What this seat still owes or gets back in a room, if anything. */
export function dinnerSettleLine(
  room: RoomDto,
  memberId: string
): DinnerSettleLine | null {
  const kind = parseRoomKind(room.kind)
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
    outgoing,
    incoming,
    accountKeys: new Map(
      room.members.flatMap((member) =>
        member.accountKey ? [[member.id, member.accountKey]] : []
      )
    ),
  }
}

export function buildSettleAllCard(
  lines: readonly DinnerSettleLine[]
): SettleAllCard | null {
  if (lines.length === 0) return null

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

/** Sheet subtitle: "2 bills · 1 trip · 1 house". The list below names people. */
export function formatSettleDetail(card: SettleAllCard): string {
  const bills = card.lines.filter((line) => line.kind === "DINNER").length
  const houses = card.lines.filter((line) => line.kind === "HOUSEHOLD").length
  const trips = card.lines.length - bills - houses
  const parts: string[] = []
  if (bills > 0) parts.push(`${bills} ${bills === 1 ? "bill" : "bills"}`)
  if (trips > 0) parts.push(`${trips} ${trips === 1 ? "trip" : "trips"}`)
  if (houses > 0) parts.push(`${houses} ${houses === 1 ? "house" : "houses"}`)
  return parts.join(" · ")
}

/**
 * What can be marked paid in bulk. Houses stay out: their payments go through
 * the house screens, which have their own permissions.
 */
export function outgoingSettleItems(lines: readonly DinnerSettleLine[]): Array<{
  code: string
  fromMemberId: string
  toMemberId: string
  amountCents: number
  currency: string
}> {
  return lines
    .filter((line) => line.kind !== "HOUSEHOLD")
    .flatMap((line) =>
      line.outgoing.map((transfer) => ({
        code: line.code,
        fromMemberId: transfer.fromId,
        toMemberId: transfer.toId,
        amountCents: transfer.amountCents,
        currency: line.currency,
      }))
    )
}

/** Covers the same rooms as `outgoingSettleItems`. */
export function formatPayAllSummary(lines: readonly DinnerSettleLine[]): {
  sentence: string
  amountLabel: string
} | null {
  const card = buildSettleAllCard(
    lines.filter((line) => line.kind !== "HOUSEHOLD" && line.oweCents > 0)
  )
  if (!card) return null
  const showCode = card.buckets.length > 1
  return {
    sentence: `You pay ${joinPersonNames(card.payeeNames)}`,
    amountLabel: card.buckets
      .filter((bucket) => bucket.oweCents > 0)
      .map((bucket) =>
        amountWithCode(bucket.oweCents, bucket.currency, showCode)
      )
      .join(" · "),
  }
}

export type ReceiveItem = {
  code: string
  fromMemberId: string
  toMemberId: string
  amountCents: number
  currency: string
}

export type PersonRow = {
  /** Stable per room + member; one tap marks this room's part received. */
  key: string
  code: string
  roomName: string
  kind: RoomKind
  /** Positive = they owe you here. */
  netCents: number
  /** What marks it received. Null when you owe, or it is settled in the house. */
  receive: ReceiveItem[] | null
}

export type PersonBalance = {
  key: string
  name: string
  currency: string
  /** Positive = they owe you overall. */
  netCents: number
  rows: PersonRow[]
}

/**
 * Your balance with each person across rooms, one entry per person and
 * currency. Seats with an account match by account. The rest match by name,
 * and join an account when only one account goes by that name.
 */
export function personBalances(
  lines: readonly DinnerSettleLine[]
): PersonBalance[] {
  const entries = lines.flatMap((line) => [
    ...line.incoming.map((transfer) => ({
      line,
      transfer,
      memberId: transfer.fromId,
      name: transfer.fromName.trim(),
      netCents: transfer.amountCents,
    })),
    ...line.outgoing.map((transfer) => ({
      line,
      transfer,
      memberId: transfer.toId,
      name: transfer.toName.trim(),
      netCents: -transfer.amountCents,
    })),
  ])

  // Name → its account, or null when several accounts share the name.
  const accountByName = new Map<string, string | null>()
  for (const { line, memberId, name } of entries) {
    const account = line.accountKeys.get(memberId)
    if (!account) continue
    const nameKey = name.toLocaleLowerCase()
    const known = accountByName.get(nameKey)
    accountByName.set(
      nameKey,
      known === undefined || known === account ? account : null
    )
  }

  const people = new Map<string, PersonBalance>()
  for (const { line, transfer, memberId, name, netCents } of entries) {
    const nameKey = name.toLocaleLowerCase()
    const personKey =
      line.accountKeys.get(memberId) ??
      accountByName.get(nameKey) ??
      `name:${nameKey}`
    const key = `${personKey}:${line.currency}`
    let person = people.get(key)
    if (!person) {
      person = { key, name, currency: line.currency, netCents: 0, rows: [] }
      people.set(key, person)
    }
    person.netCents += netCents
    person.rows.push({
      key: `${line.code}:${memberId}`,
      code: line.code,
      roomName: line.name,
      kind: line.kind,
      netCents,
      receive:
        netCents > 0 && line.kind !== "HOUSEHOLD"
          ? [
              {
                code: line.code,
                fromMemberId: transfer.fromId,
                toMemberId: transfer.toId,
                amountCents: transfer.amountCents,
                currency: line.currency,
              },
            ]
          : null,
    })
  }

  // Who owes you most first, down to who you owe most; currencies together.
  const currencies = [...new Set(lines.map((line) => line.currency))]
  return [...people.values()].sort(
    (a, b) =>
      currencies.indexOf(a.currency) - currencies.indexOf(b.currency) ||
      b.netCents - a.netCents
  )
}
