import { createServerFn } from "@tanstack/react-start"

import { signedIn } from "@/server/signed-in"
import { getRequestHeader } from "@tanstack/react-start/server"
import type { ZodType } from "zod"

import {
  accountSeatName,
  assertSeatInRoom,
  freeSeatName,
  getAuthUserId,
} from "@/server/auth-user.server"
import {
  itemizedExpenseShares,
  syncItemizedCheck,
} from "@/server/itemized-expense.server"
import {
  afterPeopleAdded,
  linkPendingSeatsForUser,
  rememberJoiner,
} from "@/server/invites.server"
import { accountKey } from "@/server/account-key.server"
import { notifyNewExpense, notifyPayments } from "@/server/notifications.server"
import { assertHostDinnerEdit } from "@/lib/dinner-bill"
import { dinnerSettleLine } from "@/lib/dinner-settle-all"
import type { DinnerSettleLine } from "@/lib/dinner-settle-all"
import {
  computeDinnerSplit,
  emptyCheckPayload,
  expenseSharesFromDinner,
  replaceMemberInItems,
  unassignMemberFromItems,
} from "@/lib/dinner-split"
import { buildExpenseShares } from "@/lib/expense-shares"
import {
  encodePaymentProof,
  paymentProofBytesFromPayload,
} from "@/lib/payment-proof"
import { prisma } from "@/lib/prisma"
import { assertRateLimit } from "@/lib/rate-limit"
import { generateRoomCode } from "@/lib/room-code"
import {
  HOUSE_SCREENS_MESSAGE,
  assertNotHousehold,
  parseRoomKind,
} from "@/lib/room-kind"
import type { RoomKind } from "@/lib/room-kind"
import {
  addExpenseSchema,
  addRoomMembersSchema,
  calibrateRoomFxSchema,
  checkPayloadSchema,
  claimMemberSchema,
  createBillSchema,
  createRoomSchema,
  deleteExpenseSchema,
  deleteRoomSchema,
  deleteSettlementSchema,
  deleteSettlementsSchema,
  getRoomByCodeSchema,
  getSettlementProofSchema,
  hideRoomSchema,
  joinRoomSchema,
  recordSettlementSchema,
  recordSettlementsSchema,
  removeRoomMemberSchema,
  renameRoomMemberSchema,
  renameRoomSchema,
  reorderExpensesSchema,
  updateExpenseSchema,
} from "@/lib/schemas"
import type { Prisma } from "@/generated/prisma/client"
import type { CheckPayloadInput } from "@/lib/schemas"
import {
  buildHouseState,
  mapRecurringOccurrence,
  mapRecurringTemplate,
  resolveHouseViewer,
} from "@/lib/house-actor"
import { houseNetFromRows } from "@/lib/house-ledger"
import { isoDateFromUtc } from "@/lib/house-month"
import type { HouseRole, HouseStateDto } from "@/lib/house-types"
import { resolvePayDetails } from "@/lib/pay-details"
import type { PayDetailsDto } from "@/lib/pay-details"
import { computeFxAdjustmentBps } from "@/lib/settle"
import type { FxCalibrationSample } from "@/lib/settle"

export type RoomMemberDto = {
  id: string
  name: string
  /** Where to send this person money. Typed by people, never read from receipts. */
  pay: PayDetailsDto | null
  /** Claimed by another signed-in person: only they can change their number. */
  payLocked: boolean
  /** This seat belongs to the signed-in viewer's account. */
  mine: boolean
  /** Tied to some account (signed in, or invited with an email that has one). */
  linked: boolean
  /** Same value for the same account in every room. Null without an account. */
  accountKey: string | null
  /** Has an email invite on it. The address itself never leaves the server. */
  invited: boolean
}

export type ExpenseShareDto = {
  memberId: string
  memberName: string
  amountCents: number
  weight: number | null
}

export type ExpenseDto = {
  id: string
  title: string
  amountCents: number
  category: string | null
  currency: string
  splitMode: string
  isPersonal: boolean
  /** True when this is someone else's personal expense (title/details hidden). */
  redacted: boolean
  paidById: string
  paidByName: string
  createdAt: string
  periodMonth: string | null
  paidOn: string | null
  createdByMemberId: string | null
  hasReceipt: boolean
  shares: ExpenseShareDto[]
}

export type SettlementDto = {
  id: string
  fromMemberId: string
  fromMemberName: string
  toMemberId: string
  toMemberName: string
  amountCents: number
  currency: string
  createdAt: string
  hasProof: boolean
  createdByMemberId: string | null
}

export type RecordedSettlementDto = SettlementDto & { code: string }

export type SettlementProofDto = {
  mimeType: string
  base64: string
}

export type CheckDto = {
  id: string
  merchant: string
  currency: string
  paidById: string
  paidByName: string
  status: "DRAFT" | "CONFIRMED"
  isPrecuenta: boolean
  expenseId: string | null
  payload: CheckPayloadInput
  createdAt: string
  updatedAt: string
}

export type OwnedRoomDto = {
  code: string
  name: string
  kind: RoomKind
  createdAt: string
  owned: boolean
  currency?: string
  /** HOUSEHOLD: viewer's net cents. Omitted when they have no seat. */
  balanceCents?: number
  /** HOUSEHOLD: everyone but guests. */
  housemateCount?: number
  /** HOUSEHOLD: what the viewer may do there. */
  viewerRole?: HouseRole
  /** The viewer's own seat, when their account has one here. */
  memberId?: string
}

export type RoomDto = {
  id: string
  code: string
  name: string
  kind: RoomKind
  /** True when the signed-in viewer created this room. */
  owned: boolean
  /**
   * Dinner: the signed-in creator, or anyone if the room has no owner yet.
   * Trips stay editable by anyone with the code.
   */
  canEdit: boolean
  /** Base / settlement currency. */
  currency: string
  /** Allowed currencies for expenses (always includes the base currency). */
  currencies: string[]
  /** Units of each currency per 1 unit of the base currency. */
  fxRates: Record<string, number>
  /** Bank FX markup in basis points from calibration (87 = +0.87%). */
  fxAdjustmentBps: number
  /** Calibration samples used to derive fxAdjustmentBps. */
  fxCalibrationSamples: FxCalibrationSample[]
  createdAt: string
  viewerSignedIn: boolean
  members: RoomMemberDto[]
  expenses: ExpenseDto[]
  settlements: SettlementDto[]
  checks: CheckDto[]
  house?: HouseStateDto
}

/** Parse with Zod but surface the first friendly message instead of a ZodError blob. */
function parseOrThrow<T>(schema: ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data)
  if (!result.success) {
    throw new Error(result.error.issues[0]?.message ?? "Invalid input")
  }
  return result.data
}

function toFxRates(value: unknown): Record<string, number> {
  if (!value || typeof value !== "object") return {}
  const out: Record<string, number> = {}
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
      out[key] = raw
    }
  }
  return out
}

function toFxCalibrationSamples(value: unknown): FxCalibrationSample[] {
  if (!Array.isArray(value)) return []
  const samples: FxCalibrationSample[] = []
  for (const row of value) {
    if (!row || typeof row !== "object") continue
    const record = row as Record<string, unknown>
    const appCents = record.appCents
    const bankCents = record.bankCents
    if (
      typeof appCents !== "number" ||
      typeof bankCents !== "number" ||
      !Number.isInteger(appCents) ||
      !Number.isInteger(bankCents) ||
      appCents <= 0 ||
      bankCents <= 0
    ) {
      continue
    }
    const sample: FxCalibrationSample = { appCents, bankCents }
    if (typeof record.expenseId === "string" && record.expenseId.length > 0) {
      sample.expenseId = record.expenseId
    }
    samples.push(sample)
  }
  return samples
}

function viewerAccess(
  room: { kind: string; ownerUserId: string | null },
  viewerUserId: string | null
): { owned: boolean; canEdit: boolean } {
  const owned = Boolean(
    room.ownerUserId && viewerUserId && room.ownerUserId === viewerUserId
  )
  const kind = parseRoomKind(room.kind)
  switch (kind) {
    case "DINNER":
      return { owned, canEdit: !room.ownerUserId || owned }
    case "TRIP":
    case "HOUSEHOLD":
      return { owned, canEdit: true }
    default: {
      const _never: never = kind
      throw new Error(`Unknown room kind: ${String(_never)}`)
    }
  }
}

function refuseHouseholdThenDinner(kind: string, dinnerMessage: string): void {
  const parsed = parseRoomKind(kind)
  switch (parsed) {
    case "HOUSEHOLD":
      throw new Error(HOUSE_SCREENS_MESSAGE)
    case "DINNER":
      throw new Error(dinnerMessage)
    case "TRIP":
      return
    default: {
      const _never: never = parsed
      throw new Error(`Unknown room kind: ${String(_never)}`)
    }
  }
}

async function assertCanRenameRoom(
  room: { kind: string; ownerUserId: string | null },
  userId: string | null
): Promise<void> {
  const kind = parseRoomKind(room.kind)
  switch (kind) {
    case "DINNER":
      assertHostDinnerEdit(room, userId)
      return
    case "HOUSEHOLD":
      if (!room.ownerUserId || userId !== room.ownerUserId) {
        throw new Error("Only the person who started this can edit it")
      }
      return
    case "TRIP":
      return
    default: {
      const _never: never = kind
      throw new Error(`Unknown room kind: ${String(_never)}`)
    }
  }
}

function clientIp(): string {
  const forwarded = getRequestHeader("x-forwarded-for")
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim()
    if (first) return first
  }
  return getRequestHeader("x-real-ip") ?? "unknown"
}

function limitWrites(action: string) {
  assertRateLimit(`write:ip:${clientIp()}:${action}`, {
    limit: 30,
    windowMs: 60_000,
    label: action,
  })
}

function namesByMemberId(
  members: Array<{ id: string; name: string }>
): Map<string, string> {
  return new Map(members.map((member) => [member.id, member.name]))
}

function expenseToDto(
  expense: {
    id: string
    title: string
    amountCents: number
    category: string | null
    currency: string | null
    splitMode: string
    isPersonal: boolean
    paidById: string
    createdAt: Date
    periodMonth?: string | null
    paidOn?: Date | null
    createdByMemberId?: string | null
    receiptMimeType?: string | null
    shares: Array<{
      memberId: string
      amountCents: number
      weight: number | null
    }>
  },
  roomCurrency: string,
  viewerMemberId: string | null | undefined,
  names: ReadonlyMap<string, string>
): ExpenseDto {
  const redacted =
    expense.isPersonal &&
    (viewerMemberId == null || expense.paidById !== viewerMemberId)
  const paidByName = names.get(expense.paidById) ?? ""

  return {
    id: expense.id,
    title: redacted ? "Personal" : expense.title,
    amountCents: expense.amountCents,
    category: redacted ? null : expense.category,
    currency: expense.currency ?? roomCurrency,
    splitMode: expense.splitMode,
    isPersonal: expense.isPersonal,
    redacted,
    paidById: expense.paidById,
    paidByName,
    createdAt: expense.createdAt.toISOString(),
    periodMonth: expense.periodMonth ?? null,
    paidOn: expense.paidOn ? isoDateFromUtc(expense.paidOn) : null,
    createdByMemberId: expense.createdByMemberId ?? null,
    hasReceipt: Boolean(expense.receiptMimeType),
    shares: redacted
      ? [
          {
            memberId: expense.paidById,
            memberName: paidByName,
            amountCents: expense.amountCents,
            weight: null,
          },
        ]
      : expense.shares.map((share) => ({
          memberId: share.memberId,
          memberName: names.get(share.memberId) ?? "",
          amountCents: share.amountCents,
          weight: share.weight ?? null,
        })),
  }
}

export function checkToDto(check: {
  id: string
  merchant: string
  currency: string
  paidById: string
  paidBy: { name: string }
  status: string
  isPrecuenta: boolean
  expenseId: string | null
  payload: unknown
  createdAt: Date
  updatedAt: Date
}): CheckDto {
  const parsed = checkPayloadSchema.safeParse(check.payload)
  return {
    id: check.id,
    merchant: check.merchant,
    currency: check.currency,
    paidById: check.paidById,
    paidByName: check.paidBy.name,
    status: check.status === "CONFIRMED" ? "CONFIRMED" : "DRAFT",
    isPrecuenta: check.isPrecuenta,
    expenseId: check.expenseId,
    payload: parsed.success ? parsed.data : emptyCheckPayload(),
    createdAt: check.createdAt.toISOString(),
    updatedAt: check.updatedAt.toISOString(),
  }
}

function settlementToDto(
  settlement: {
    id: string
    fromMemberId: string
    toMemberId: string
    amountCents: number
    currency: string
    createdAt: Date
    proofMimeType?: string | null
    createdByMemberId?: string | null
  },
  names: ReadonlyMap<string, string>
): SettlementDto {
  return {
    id: settlement.id,
    fromMemberId: settlement.fromMemberId,
    fromMemberName: names.get(settlement.fromMemberId) ?? "",
    toMemberId: settlement.toMemberId,
    toMemberName: names.get(settlement.toMemberId) ?? "",
    amountCents: settlement.amountCents,
    currency: settlement.currency,
    createdAt: settlement.createdAt.toISOString(),
    hasProof: Boolean(settlement.proofMimeType),
    createdByMemberId: settlement.createdByMemberId ?? null,
  }
}

/** Shared by loadRoomByCode and listMySettleLines. Never selects receiptBytes or proofBytes. */
const roomDetailSelect = {
  id: true,
  code: true,
  name: true,
  kind: true,
  ownerUserId: true,
  currency: true,
  currencies: true,
  fxRates: true,
  fxAdjustmentBps: true,
  fxCalibrationSamples: true,
  createdAt: true,
  members: {
    orderBy: { name: "asc" as const },
    include: {
      // Only an email that actually went out counts as "Invited".
      invites: {
        where: { status: { in: ["SENT", "ACCEPTED"] } },
        select: { id: true },
        take: 1,
      },
    },
  },
  expenses: {
    orderBy: [{ sortIndex: "asc" as const }, { createdAt: "desc" as const }],
    select: {
      id: true,
      title: true,
      amountCents: true,
      category: true,
      currency: true,
      splitMode: true,
      isPersonal: true,
      paidById: true,
      createdAt: true,
      periodMonth: true,
      paidOn: true,
      createdByMemberId: true,
      receiptMimeType: true,
      shares: {
        select: {
          memberId: true,
          amountCents: true,
          weight: true,
        },
      },
    },
  },
  settlements: {
    orderBy: { createdAt: "desc" as const },
    select: {
      id: true,
      fromMemberId: true,
      toMemberId: true,
      amountCents: true,
      currency: true,
      createdAt: true,
      proofMimeType: true,
      createdByMemberId: true,
    },
  },
  checks: {
    orderBy: { createdAt: "desc" as const },
    select: {
      id: true,
      merchant: true,
      currency: true,
      paidById: true,
      status: true,
      isPrecuenta: true,
      expenseId: true,
      payload: true,
      createdAt: true,
      updatedAt: true,
    },
  },
  templates: {
    include: {
      shares: true,
      occurrences: true,
    },
  },
}

const payProfileSelect = {
  userId: true,
  account: true,
  label: true,
  accountType: true,
} as const

type PayProfileRow = {
  userId: string
  account: string
  label: string | null
  accountType: string | null
}

async function loadPayProfiles(
  userIds: Iterable<string | null | undefined>
): Promise<Map<string, PayProfileRow>> {
  const ids = [
    ...new Set(
      [...userIds].filter((id): id is string => typeof id === "string")
    ),
  ]
  if (ids.length === 0) return new Map()
  const rows = await prisma.payProfile.findMany({
    where: { userId: { in: ids } },
    select: payProfileSelect,
  })
  return new Map(rows.map((row) => [row.userId, row]))
}

function roomRowToDto(
  room: {
    id: string
    code: string
    name: string
    kind: string
    ownerUserId: string | null
    currency: string
    currencies: string[]
    fxRates: unknown
    fxAdjustmentBps: number
    fxCalibrationSamples: unknown
    createdAt: Date
    members: Array<{
      id: string
      name: string
      userId: string | null
      isGuest: boolean
      joinedOn: Date | null
      leftOn: Date | null
      payAccount: string | null
      payLabel: string | null
      payAccountType: string | null
      invites: Array<{ id: string }>
    }>
    expenses: Array<{
      id: string
      title: string
      amountCents: number
      category: string | null
      currency: string | null
      splitMode: string
      isPersonal: boolean
      paidById: string
      createdAt: Date
      periodMonth: string | null
      paidOn: Date | null
      createdByMemberId: string | null
      receiptMimeType: string | null
      shares: Array<{
        memberId: string
        amountCents: number
        weight: number | null
      }>
    }>
    settlements: Array<{
      id: string
      fromMemberId: string
      toMemberId: string
      amountCents: number
      currency: string
      createdAt: Date
      proofMimeType: string | null
      createdByMemberId: string | null
    }>
    checks: Array<{
      id: string
      merchant: string
      currency: string
      paidById: string
      status: string
      isPrecuenta: boolean
      expenseId: string | null
      payload: unknown
      createdAt: Date
      updatedAt: Date
    }>
    templates: Array<{
      id: string
      title: string
      category: string
      kind: string
      amountCents: number | null
      dueDay: number
      paidById: string
      splitMode: string
      startMonth: string
      archivedAt: Date | null
      createdByMemberId: string | null
      shares: Array<{
        memberId: string
        weight: number | null
        amountCents: number | null
      }>
      occurrences: Array<{
        templateId: string
        periodMonth: string
        status: string
        expenseId: string | null
      }>
    }>
  },
  viewerUserId: string | null,
  profileByUser: ReadonlyMap<string, PayProfileRow>
): RoomDto {
  const names = namesByMemberId(room.members)
  const access = viewerAccess(room, viewerUserId)
  const viewerSeatId =
    room.members.find(
      (member) => viewerUserId && member.userId === viewerUserId
    )?.id ?? null
  const currencies =
    room.currencies.length > 0
      ? Array.from(new Set([room.currency, ...room.currencies]))
      : [room.currency]
  const kind = parseRoomKind(room.kind)
  const house =
    kind === "HOUSEHOLD"
      ? buildHouseState({
          ownerUserId: room.ownerUserId,
          members: room.members,
          templates: room.templates.map(mapRecurringTemplate),
          occurrences: room.templates.flatMap((template) =>
            template.occurrences.map(mapRecurringOccurrence)
          ),
          authUserId: viewerUserId,
        })
      : undefined

  return {
    id: room.id,
    code: room.code,
    name: room.name,
    kind,
    owned: access.owned,
    canEdit: access.canEdit,
    currency: room.currency,
    currencies,
    fxRates: toFxRates(room.fxRates),
    fxAdjustmentBps: room.fxAdjustmentBps,
    fxCalibrationSamples: toFxCalibrationSamples(room.fxCalibrationSamples),
    createdAt: room.createdAt.toISOString(),
    viewerSignedIn: viewerUserId != null,
    members: room.members.map((member) => ({
      id: member.id,
      name: member.name,
      pay: resolvePayDetails(member, profileByUser),
      payLocked: Boolean(member.userId && member.userId !== viewerUserId),
      mine: Boolean(viewerUserId && member.userId === viewerUserId),
      linked: Boolean(member.userId),
      accountKey: member.userId ? accountKey(member.userId) : null,
      invited: member.invites.length > 0,
    })),
    // Include others' personal expenses (redacted) so bank FX calibration can
    // use them; home/settle UIs hide redacted rows from the main lists.
    expenses: room.expenses.map((expense) =>
      expenseToDto(expense, room.currency, viewerSeatId, names)
    ),
    settlements: room.settlements.map((settlement) =>
      settlementToDto(settlement, names)
    ),
    checks: room.checks.map((check) =>
      checkToDto({
        ...check,
        paidBy: { name: names.get(check.paidById) ?? "" },
      })
    ),
    ...(house ? { house } : {}),
  }
}

async function loadRoomByCode(code: string): Promise<RoomDto | null> {
  const room = await prisma.room.findUnique({
    where: { code },
    select: roomDetailSelect,
  })
  if (!room) return null

  const viewerUserId = await getAuthUserId()
  const profileByUser = await loadPayProfiles(
    room.members.map((member) => member.userId)
  )
  return roomRowToDto(room, viewerUserId, profileByUser)
}

/** The account's name first, then everyone else once, none sharing it. */
function withCreatorName(creator: string, others: string[]): string[] {
  const names = [creator]
  for (const raw of others) {
    const name = raw.trim()
    if (!name) continue
    if (names.some((taken) => taken.toLowerCase() === name.toLowerCase())) {
      continue
    }
    names.push(name)
  }
  return names
}

export const createRoom = createServerFn({ method: "POST" })
  .middleware([signedIn])
  .validator((data: unknown) => parseOrThrow(createRoomSchema, data))
  .handler(async ({ data, context }): Promise<RoomDto> => {
    limitWrites("create-room")
    const kind = parseRoomKind(data.kind)
    let currencies: string[]
    let fxRates: Record<string, number>
    switch (kind) {
      case "HOUSEHOLD":
        throw new Error(HOUSE_SCREENS_MESSAGE)
      case "DINNER":
        currencies = [data.currency]
        fxRates = {}
        break
      case "TRIP":
        currencies = Array.from(new Set([data.currency, ...data.currencies]))
        fxRates = data.fxRates ?? {}
        break
      default: {
        const _never: never = kind
        throw new Error(`Unknown room kind: ${String(_never)}`)
      }
    }
    const ownerUserId = context.userId
    const memberNames = withCreatorName(
      await accountSeatName(),
      data.memberNames.slice(1)
    )

    for (let attempt = 0; attempt < 8; attempt += 1) {
      const code = generateRoomCode(7)
      try {
        const room = await prisma.room.create({
          data: {
            code,
            name: data.name,
            kind,
            currency: data.currency,
            currencies,
            fxRates,
            ...(ownerUserId ? { ownerUserId } : {}),
            members: {
              create: memberNames.map((memberName, index) => ({
                name: memberName,
                // The creator's seat carries their pay profile into this room.
                ...(index === 0 && ownerUserId ? { userId: ownerUserId } : {}),
              })),
            },
          },
        })
        if (ownerUserId) {
          const seats = await prisma.member.findMany({
            where: { roomId: room.id, NOT: { userId: ownerUserId } },
            select: { id: true, name: true },
          })
          await afterPeopleAdded({
            roomId: room.id,
            userId: ownerUserId,
            added: seats,
            invites: data.invites,
          })
        }
        const loaded = await loadRoomByCode(room.code)
        if (!loaded) throw new Error("Failed to load room")
        return loaded
      } catch (error) {
        const isUnique =
          typeof error === "object" &&
          error !== null &&
          "code" in error &&
          (error as { code: string }).code === "P2002"
        if (!isUnique) throw error
      }
    }
    throw new Error("Could not allocate a room code")
  })

export type CreatedBillDto = {
  room: RoomDto
  /** The creator's seat, so this device can remember who it is. */
  creatorMemberId: string
}

/**
 * Starts a bill only once it has something in it: the people, and the ticket
 * when there are items. One transaction, so a failed save leaves no empty bill.
 */
export const createBill = createServerFn({ method: "POST" })
  .middleware([signedIn])
  .validator((data: unknown) => parseOrThrow(createBillSchema, data))
  .handler(async ({ data, context }): Promise<CreatedBillDto> => {
    limitWrites("create-bill")
    const ownerUserId = context.userId
    const creatorName = await accountSeatName()
    const otherNames = new Set<string>()
    const people = data.people.map((person, index) => {
      if (index === 0) return { ...person, name: creatorName }
      const name = freeSeatName(person.name, [creatorName, ...otherNames])
      otherNames.add(name)
      return { ...person, name }
    })
    const name = data.name.slice(0, 60)

    for (let attempt = 0; attempt < 8; attempt += 1) {
      const code = generateRoomCode(7)
      try {
        const created = await prisma.$transaction(async (tx) => {
          const room = await tx.room.create({
            data: {
              code,
              name,
              kind: "DINNER",
              currency: data.currency,
              currencies: [data.currency],
              fxRates: {},
              ...(ownerUserId ? { ownerUserId } : {}),
            },
          })
          const realId = new Map<string, string>()
          const seats: Array<{ id: string; name: string }> = []
          for (const [index, person] of people.entries()) {
            const member = await tx.member.create({
              data: {
                roomId: room.id,
                name: person.name,
                // The creator's seat carries their pay profile into this room.
                ...(index === 0 && ownerUserId ? { userId: ownerUserId } : {}),
              },
              select: { id: true, name: true },
            })
            realId.set(person.draftId, member.id)
            if (index > 0) seats.push(member)
          }
          const creatorMemberId = realId.get(people[0].draftId)!
          const paidById = realId.get(data.paidByDraftId)!

          if (data.payload) {
            let items = data.payload.items
            for (const [draftId, memberId] of realId) {
              items = replaceMemberInItems(items, draftId, memberId)
            }
            const payload = { ...data.payload, items }
            const split = computeDinnerSplit({
              items: payload.items,
              adjustments: payload.adjustments,
              tip: payload.tip,
              notedTotalCents: payload.notedTotalCents,
            })
            const memberIds = new Set(realId.values())
            const shares = expenseSharesFromDinner(split)
            if (shares.some((share) => !memberIds.has(share.memberId))) {
              throw new Error("Share member is not on this bill")
            }
            const confirm =
              split.canConfirm && split.totalCents > 0 && shares.length > 0
            const expense = confirm
              ? await tx.expense.create({
                  data: {
                    roomId: room.id,
                    title: name.slice(0, 80) || "Bill",
                    amountCents: split.totalCents,
                    category: "Food",
                    currency: data.currency,
                    splitMode: "AMOUNT",
                    isPersonal: false,
                    paidById,
                    sortIndex: 0,
                    shares: {
                      create: shares.map((share) => ({
                        memberId: share.memberId,
                        amountCents: share.amountCents,
                        weight: null,
                      })),
                    },
                  },
                  select: { id: true },
                })
              : null
            await tx.check.create({
              data: {
                roomId: room.id,
                merchant: name,
                currency: data.currency,
                paidById,
                isPrecuenta: data.isPrecuenta,
                payload,
                status: expense ? "CONFIRMED" : "DRAFT",
                expenseId: expense?.id ?? null,
              },
            })
          }
          return { roomId: room.id, creatorMemberId, seats }
        })

        await afterPeopleAdded({
          roomId: created.roomId,
          userId: ownerUserId,
          added: created.seats,
          invites: data.invites,
        })
        const loaded = await loadRoomByCode(code)
        if (!loaded) throw new Error("Failed to load bill")
        return { room: loaded, creatorMemberId: created.creatorMemberId }
      } catch (error) {
        const isUnique =
          typeof error === "object" &&
          error !== null &&
          "code" in error &&
          (error as { code: string }).code === "P2002"
        if (!isUnique) throw error
      }
    }
    throw new Error("Could not allocate a room code")
  })

export const getRoomByCode = createServerFn({ method: "GET" })
  .middleware([signedIn])
  .validator((data: unknown) => parseOrThrow(getRoomByCodeSchema, data))
  .handler(async ({ data }): Promise<RoomDto | null> => {
    return await loadRoomByCode(data.code)
  })

/**
 * "I'm not on the list": a new seat named after the account. Someone who
 * already has a seat here gets that one back instead of a second.
 */
export const joinRoom = createServerFn({ method: "POST" })
  .middleware([signedIn])
  .validator((data: unknown) => parseOrThrow(joinRoomSchema, data))
  .handler(
    async ({ data, context }): Promise<{ room: RoomDto; memberId: string }> => {
      limitWrites("join-room")
      const userId = context.userId
      const existing = await prisma.room.findUnique({
        where: { code: data.code },
        include: {
          members: { select: { id: true, name: true, userId: true } },
        },
      })
      if (!existing) throw new Error("Trip not found")
      assertNotHousehold(existing.kind)

      const mine = existing.members.find((member) => member.userId === userId)
      let memberId = mine?.id
      if (!memberId) {
        const joined = await prisma.member.create({
          data: {
            roomId: existing.id,
            name: freeSeatName(
              await accountSeatName(),
              existing.members.map((member) => member.name)
            ),
            userId,
          },
        })
        await rememberJoiner({ memberId: joined.id, userId })
        memberId = joined.id
      }
      const room = await loadRoomByCode(data.code)
      if (!room) throw new Error("Trip not found")
      return { room, memberId }
    }
  )

/** Add people to a trip or dinner by name, before they join. */
export const addRoomMembers = createServerFn({ method: "POST" })
  .middleware([signedIn])
  .validator((data: unknown) => parseOrThrow(addRoomMembersSchema, data))
  .handler(async ({ data }): Promise<RoomDto> => {
    limitWrites("add-members")
    const room = await prisma.room.findUnique({
      where: { code: data.code },
      include: { members: true },
    })
    if (!room) throw new Error("Room not found")
    await assertSeatInRoom(room)
    assertNotHousehold(room.kind)
    const authUserId = await getAuthUserId()
    assertHostDinnerEdit(room, authUserId)

    const existing = new Set(
      room.members.map((member) => member.name.toLowerCase())
    )
    const toCreate: string[] = []
    for (const name of data.names) {
      const key = name.toLowerCase()
      if (existing.has(key)) continue
      existing.add(key)
      toCreate.push(name)
    }
    if (toCreate.length > 0) {
      const created = await prisma.member.createManyAndReturn({
        data: toCreate.map((name) => ({ roomId: room.id, name })),
        select: { id: true, name: true },
      })
      await afterPeopleAdded({
        roomId: room.id,
        userId: authUserId,
        added: created,
        invites: data.invites,
      })
    }

    const loaded = await loadRoomByCode(data.code)
    if (!loaded) throw new Error("Room not found")
    return loaded
  })

/** Rename someone on a trip or dinner bill. Join-by-code still matches the new name. */
export const renameRoomMember = createServerFn({ method: "POST" })
  .middleware([signedIn])
  .validator((data: unknown) => parseOrThrow(renameRoomMemberSchema, data))
  .handler(async ({ data }): Promise<RoomDto> => {
    limitWrites("rename-member")
    const room = await prisma.room.findUnique({
      where: { code: data.code },
      include: { members: true },
    })
    if (!room) throw new Error("Room not found")
    await assertSeatInRoom(room)
    assertNotHousehold(room.kind)
    const authUserId = await getAuthUserId()
    assertHostDinnerEdit(room, authUserId)
    const member = room.members.find((entry) => entry.id === data.memberId)
    if (!member) throw new Error("Person not found")
    const taken = room.members.some(
      (entry) =>
        entry.id !== member.id &&
        entry.name.toLowerCase() === data.name.toLowerCase()
    )
    if (taken) throw new Error("Someone already has that name")
    if (member.name !== data.name) {
      await prisma.member.update({
        where: { id: member.id },
        data: { name: data.name },
      })
    }
    // Everyone in a room is one of your contacts: save the new name, and
    // invite the seat when it was replaced by a contact with an email.
    await afterPeopleAdded({
      roomId: room.id,
      userId: authUserId,
      added: [{ id: member.id, name: data.name }],
      invites:
        data.email && !member.userId
          ? [{ name: data.name, email: data.email }]
          : [],
    })
    const loaded = await loadRoomByCode(data.code)
    if (!loaded) throw new Error("Room not found")
    return loaded
  })

/**
 * Take someone off a trip or dinner. Draft items they had go back to unassigned.
 * Confirmed bills, payers, and open payments are blocked with a reason.
 */
export const removeRoomMember = createServerFn({ method: "POST" })
  .middleware([signedIn])
  .validator((data: unknown) => parseOrThrow(removeRoomMemberSchema, data))
  .handler(async ({ data }): Promise<RoomDto> => {
    limitWrites("remove-member")
    const room = await prisma.room.findUnique({
      where: { code: data.code },
      include: {
        members: true,
        checks: true,
        expenses: { include: { shares: true } },
        settlements: true,
      },
    })
    if (!room) throw new Error("Room not found")
    await assertSeatInRoom(room)
    assertNotHousehold(room.kind)
    assertHostDinnerEdit(room, await getAuthUserId())
    if (room.members.length <= 1) {
      throw new Error("Keep at least one person")
    }
    const member = room.members.find((entry) => entry.id === data.memberId)
    if (!member) throw new Error("Person not found")

    const paidCheck = room.checks.some((check) => check.paidById === member.id)
    const paidExpense = room.expenses.some(
      (expense) => expense.paidById === member.id
    )
    if (paidCheck || paidExpense) {
      throw new Error("This person paid. Pick someone else first.")
    }

    const onExpense = room.expenses.some((expense) =>
      expense.shares.some((share) => share.memberId === member.id)
    )
    if (onExpense) {
      throw new Error(
        parseRoomKind(room.kind) === "DINNER"
          ? "Move the bill back to draft first"
          : "They're on an expense. Take them off it first."
      )
    }

    const onSettlement = room.settlements.some(
      (settlement) =>
        settlement.fromMemberId === member.id ||
        settlement.toMemberId === member.id
    )
    if (onSettlement) {
      throw new Error("Undo their payments first")
    }

    await prisma.$transaction(async (tx) => {
      for (const check of room.checks) {
        const parsed = checkPayloadSchema.safeParse(check.payload)
        if (!parsed.success) continue
        const items = unassignMemberFromItems(parsed.data.items, member.id)
        if (JSON.stringify(items) === JSON.stringify(parsed.data.items)) {
          continue
        }
        const payload: CheckPayloadInput = { ...parsed.data, items }
        await tx.check.update({
          where: { id: check.id },
          data: { payload },
        })
      }
      await tx.member.delete({ where: { id: member.id } })
    })

    const loaded = await loadRoomByCode(data.code)
    if (!loaded) throw new Error("Room not found")
    return loaded
  })

/** Dinner title: host only once a creator exists. Scan-first create still names it from the ticket. */
export const renameRoom = createServerFn({ method: "POST" })
  .middleware([signedIn])
  .validator((data: unknown) => parseOrThrow(renameRoomSchema, data))
  .handler(async ({ data }): Promise<RoomDto> => {
    limitWrites("rename-room")
    const room = await prisma.room.findUnique({
      where: { code: data.code },
      select: { id: true, kind: true, ownerUserId: true },
    })
    if (!room) throw new Error("Room not found")
    await assertSeatInRoom(room)
    await assertCanRenameRoom(room, await getAuthUserId())
    await prisma.room.update({
      where: { code: data.code },
      data: { name: data.name },
    })
    if (parseRoomKind(room.kind) === "DINNER") {
      await prisma.check.updateMany({
        where: { roomId: room.id },
        data: { merchant: data.name },
      })
    }
    const loaded = await loadRoomByCode(data.code)
    if (!loaded) throw new Error("Room not found")
    return loaded
  })

/**
 * "That's me": tie this account to a seat someone added by name. Taking a
 * new seat lets go of the one this account had in the same room.
 */
export const claimMemberById = createServerFn({ method: "POST" })
  .middleware([signedIn])
  .validator((data: unknown) => parseOrThrow(claimMemberSchema, data))
  .handler(
    async ({ data, context }): Promise<{ memberId: string; name: string }> => {
      limitWrites("claim-member")
      const userId = context.userId
      const room = await prisma.room.findUnique({
        where: { code: data.code },
        include: { members: true },
      })
      if (!room) throw new Error("Trip not found")
      assertNotHousehold(room.kind)
      const member = room.members.find((entry) => entry.id === data.memberId)
      if (!member) throw new Error("Member not found in this trip")
      if (member.userId === userId) {
        return { memberId: member.id, name: member.name }
      }
      if (member.userId) throw new Error("Someone else already took this name")

      const linked = await prisma.$transaction(async (tx) => {
        await tx.member.updateMany({
          where: { roomId: room.id, userId },
          data: { userId: null },
        })
        return tx.member.updateMany({
          where: { id: member.id, userId: null },
          data: { userId },
        })
      })
      if (linked.count === 0)
        throw new Error("Someone else already took this name")
      await rememberJoiner({ memberId: member.id, userId })
      return { memberId: member.id, name: member.name }
    }
  )

/**
 * "That's not me": untie the signed-in account from its seat in a trip or
 * bill, so picking another person can link that one instead.
 */
export const releaseMySeat = createServerFn({ method: "POST" })
  .middleware([signedIn])
  .validator((data: unknown) => parseOrThrow(claimMemberSchema, data))
  .handler(async ({ data }): Promise<{ released: boolean }> => {
    const userId = await getAuthUserId()
    if (!userId) return { released: false }
    const room = await prisma.room.findUnique({
      where: { code: data.code },
      select: { id: true, kind: true },
    })
    if (!room) throw new Error("Trip not found")
    assertNotHousehold(room.kind)
    const result = await prisma.member.updateMany({
      where: { id: data.memberId, roomId: room.id, userId },
      data: { userId: null },
    })
    return { released: result.count > 0 }
  })

export const addExpense = createServerFn({ method: "POST" })
  .middleware([signedIn])
  .validator((data: unknown) => parseOrThrow(addExpenseSchema, data))
  .handler(async ({ data }): Promise<ExpenseDto> => {
    limitWrites("add-expense")
    const room = await prisma.room.findUnique({
      where: { code: data.code },
      include: { members: true },
    })
    if (!room) throw new Error("Trip not found")
    await assertSeatInRoom(room)
    refuseHouseholdThenDinner(room.kind, "Charges are added from the bill")

    const memberIds = new Set(room.members.map((member) => member.id))
    if (!memberIds.has(data.paidById)) {
      throw new Error("Payer is not in this trip")
    }
    for (const split of data.splits) {
      if (!memberIds.has(split.memberId)) {
        throw new Error("Share member is not in this trip")
      }
    }

    const allowedCurrencies =
      room.currencies.length > 0
        ? Array.from(new Set([room.currency, ...room.currencies]))
        : [room.currency]
    const currency =
      data.currency && allowedCurrencies.includes(data.currency)
        ? data.currency
        : (data.currency ?? room.currency)
    const write = data.itemized
      ? { ...data, ...itemizedExpenseShares(data.itemized, memberIds) }
      : data
    const { splitMode, shares } = buildExpenseShares(write)

    // Newest at top: list order is sortIndex asc, then createdAt desc.
    // Place new rows just above the current minimum sortIndex.
    const minSort = await prisma.expense.aggregate({
      where: { roomId: room.id },
      _min: { sortIndex: true },
    })
    const sortIndex =
      minSort._min.sortIndex == null ? 0 : minSort._min.sortIndex - 1

    const expense = await prisma.$transaction(async (tx) => {
      const created = await tx.expense.create({
        data: {
          roomId: room.id,
          title: data.title,
          amountCents: write.amountCents,
          category: data.category,
          currency,
          splitMode,
          isPersonal: data.isPersonal,
          paidById: data.paidById,
          sortIndex,
          shares: {
            create: shares.map((share) => ({
              memberId: share.memberId,
              amountCents: share.amountCents,
              weight: share.weight,
            })),
          },
        },
        include: {
          shares: true,
        },
      })
      if (data.itemized) {
        await syncItemizedCheck(tx, {
          roomId: room.id,
          expenseId: created.id,
          title: data.title,
          currency,
          paidById: data.paidById,
          payload: data.itemized,
        })
      }
      return created
    })

    await notifyNewExpense({
      expenseId: expense.id,
      actorUserId: await getAuthUserId(),
    })
    return expenseToDto(
      expense,
      room.currency,
      data.paidById,
      namesByMemberId(room.members)
    )
  })

export const updateExpense = createServerFn({ method: "POST" })
  .middleware([signedIn])
  .validator((data: unknown) => parseOrThrow(updateExpenseSchema, data))
  .handler(async ({ data }): Promise<ExpenseDto> => {
    limitWrites("update-expense")
    const room = await prisma.room.findUnique({
      where: { code: data.code },
      include: { members: true },
    })
    if (!room) throw new Error("Trip not found")
    await assertSeatInRoom(room)
    refuseHouseholdThenDinner(room.kind, "Charges are edited from the bill")

    const existing = await prisma.expense.findFirst({
      where: { id: data.expenseId, roomId: room.id },
      select: { id: true },
    })
    if (!existing) throw new Error("Expense not found")

    const memberIds = new Set(room.members.map((member) => member.id))
    if (!memberIds.has(data.paidById)) {
      throw new Error("Payer is not in this trip")
    }
    for (const split of data.splits) {
      if (!memberIds.has(split.memberId)) {
        throw new Error("Share member is not in this trip")
      }
    }

    const allowedCurrencies =
      room.currencies.length > 0
        ? Array.from(new Set([room.currency, ...room.currencies]))
        : [room.currency]
    const currency =
      data.currency && allowedCurrencies.includes(data.currency)
        ? data.currency
        : (data.currency ?? room.currency)
    const write = data.itemized
      ? { ...data, ...itemizedExpenseShares(data.itemized, memberIds) }
      : data
    const { splitMode, shares } = buildExpenseShares(write)

    const expense = await prisma.$transaction(async (tx) => {
      await tx.expenseShare.deleteMany({
        where: { expenseId: data.expenseId },
      })
      const updated = await tx.expense.update({
        where: { id: data.expenseId },
        data: {
          title: data.title,
          amountCents: write.amountCents,
          category: data.category,
          currency,
          splitMode,
          isPersonal: data.isPersonal,
          paidById: data.paidById,
          shares: {
            create: shares.map((share) => ({
              memberId: share.memberId,
              amountCents: share.amountCents,
              weight: share.weight,
            })),
          },
        },
        include: {
          shares: true,
        },
      })
      await syncItemizedCheck(tx, {
        roomId: room.id,
        expenseId: updated.id,
        title: data.title,
        currency,
        paidById: data.paidById,
        payload: data.itemized ?? null,
      })
      return updated
    })

    return expenseToDto(
      expense,
      room.currency,
      data.paidById,
      namesByMemberId(room.members)
    )
  })

export const deleteExpense = createServerFn({ method: "POST" })
  .middleware([signedIn])
  .validator((data: unknown) => parseOrThrow(deleteExpenseSchema, data))
  .handler(async ({ data }): Promise<{ expenseId: string }> => {
    limitWrites("delete-expense")
    const room = await prisma.room.findUnique({
      where: { code: data.code },
      select: { id: true, kind: true, ownerUserId: true },
    })
    if (!room) throw new Error("Trip not found")
    await assertSeatInRoom(room)
    refuseHouseholdThenDinner(room.kind, "Charges are deleted from the bill")

    const existing = await prisma.expense.findFirst({
      where: { id: data.expenseId, roomId: room.id },
      select: { id: true },
    })
    if (!existing) throw new Error("Expense not found")

    await prisma.$transaction([
      prisma.check.deleteMany({ where: { expenseId: data.expenseId } }),
      prisma.expense.delete({ where: { id: data.expenseId } }),
    ])
    return { expenseId: data.expenseId }
  })

/** Persist a manual drag-to-reorder so every trip member sees the same order. */
export const reorderExpenses = createServerFn({ method: "POST" })
  .middleware([signedIn])
  .validator((data: unknown) => parseOrThrow(reorderExpensesSchema, data))
  .handler(async ({ data }): Promise<{ expenseIds: string[] }> => {
    limitWrites("reorder-expenses")
    const room = await prisma.room.findUnique({
      where: { code: data.code },
      select: { id: true, kind: true, ownerUserId: true },
    })
    if (!room) throw new Error("Trip not found")
    await assertSeatInRoom(room)
    refuseHouseholdThenDinner(room.kind, "Bills do not reorder trip expenses")

    const roomExpenses = await prisma.expense.findMany({
      where: { roomId: room.id },
      select: { id: true, isPersonal: true },
    })
    const roomById = new Map(
      roomExpenses.map((expense) => [expense.id, expense])
    )
    const orderedIds = data.expenseIds

    if (new Set(orderedIds).size !== orderedIds.length) {
      throw new Error("Reorder list has duplicate expenses")
    }
    for (const id of orderedIds) {
      if (!roomById.has(id)) {
        throw new Error("Unknown expense in reorder")
      }
    }
    // Clients only see their own personal expenses; other members' personal
    // rows may be omitted. Every shared expense must still be present.
    for (const expense of roomExpenses) {
      if (!expense.isPersonal && !orderedIds.includes(expense.id)) {
        throw new Error("Reorder must include every shared expense")
      }
    }

    await prisma.$transaction(
      orderedIds.map((id, index) =>
        prisma.expense.update({
          where: { id },
          data: { sortIndex: index },
        })
      )
    )

    return { expenseIds: orderedIds }
  })

export const recordSettlement = createServerFn({ method: "POST" })
  .middleware([signedIn])
  .validator((data: unknown) => parseOrThrow(recordSettlementSchema, data))
  .handler(async ({ data }): Promise<SettlementDto> => {
    limitWrites("record-settlement")
    const room = await prisma.room.findUnique({
      where: { code: data.code },
      include: { members: true },
    })
    if (!room) throw new Error("Trip not found")
    await assertSeatInRoom(room)
    assertNotHousehold(room.kind)
    if (data.fromMemberId === data.toMemberId) {
      throw new Error("Settlement needs two different members")
    }

    const memberIds = new Set(room.members.map((member) => member.id))
    if (!memberIds.has(data.fromMemberId) || !memberIds.has(data.toMemberId)) {
      throw new Error("Settlement member is not in this trip")
    }

    const allowedCurrencies =
      room.currencies.length > 0
        ? Array.from(new Set([room.currency, ...room.currencies]))
        : [room.currency]
    const currency =
      data.currency && allowedCurrencies.includes(data.currency)
        ? data.currency
        : room.currency

    let proof:
      { proofBytes: Uint8Array<ArrayBuffer>; proofMimeType: string } | undefined
    if (data.proof) {
      const stored = paymentProofBytesFromPayload(data.proof)
      proof = {
        proofBytes: new Uint8Array(stored.bytes),
        proofMimeType: stored.mimeType,
      }
    }

    const settlement = await prisma.settlement.create({
      data: {
        roomId: room.id,
        fromMemberId: data.fromMemberId,
        toMemberId: data.toMemberId,
        amountCents: data.amountCents,
        currency,
        ...proof,
      },
    })

    await notifyPayments({
      settlementIds: [settlement.id],
      actorUserId: await getAuthUserId(),
    })
    return settlementToDto(settlement, namesByMemberId(room.members))
  })

export const recordSettlements = createServerFn({ method: "POST" })
  .middleware([signedIn])
  .validator((data: unknown) => parseOrThrow(recordSettlementsSchema, data))
  .handler(async ({ data }): Promise<RecordedSettlementDto[]> => {
    limitWrites("record-settlement")
    let proof:
      { proofBytes: Uint8Array<ArrayBuffer>; proofMimeType: string } | undefined
    if (data.proof) {
      const stored = paymentProofBytesFromPayload(data.proof)
      proof = {
        proofBytes: new Uint8Array(stored.bytes),
        proofMimeType: stored.mimeType,
      }
    }

    const recorded = await prisma.$transaction(async (tx) => {
      const created: RecordedSettlementDto[] = []
      for (const item of data.items) {
        if (item.fromMemberId === item.toMemberId) {
          throw new Error("Settlement needs two different members")
        }
        const room = await tx.room.findUnique({
          where: { code: item.code },
          include: { members: true },
        })
        if (!room) throw new Error("Trip not found")
        await assertSeatInRoom(room)
        assertNotHousehold(room.kind)
        const memberIds = new Set(room.members.map((member) => member.id))
        if (
          !memberIds.has(item.fromMemberId) ||
          !memberIds.has(item.toMemberId)
        ) {
          throw new Error("Settlement member is not in this trip")
        }
        const allowedCurrencies =
          room.currencies.length > 0
            ? Array.from(new Set([room.currency, ...room.currencies]))
            : [room.currency]
        const currency =
          item.currency && allowedCurrencies.includes(item.currency)
            ? item.currency
            : room.currency
        const copiedProof = proof
          ? {
              proofBytes: new Uint8Array(proof.proofBytes),
              proofMimeType: proof.proofMimeType,
            }
          : undefined
        const settlement = await tx.settlement.create({
          data: {
            roomId: room.id,
            fromMemberId: item.fromMemberId,
            toMemberId: item.toMemberId,
            amountCents: item.amountCents,
            currency,
            ...copiedProof,
          },
        })
        created.push({
          ...settlementToDto(settlement, namesByMemberId(room.members)),
          code: room.code,
        })
      }
      return created
    })
    await notifyPayments({
      settlementIds: recorded.map((row) => row.id),
      actorUserId: await getAuthUserId(),
    })
    return recorded
  })

export const getSettlementProof = createServerFn({ method: "GET" })
  .middleware([signedIn])
  .validator((data: unknown) => parseOrThrow(getSettlementProofSchema, data))
  .handler(async ({ data }): Promise<SettlementProofDto | null> => {
    assertRateLimit(`proof:ip:${clientIp()}`, {
      limit: 60,
      windowMs: 60_000,
      label: "payment photos",
    })
    const room = await prisma.room.findUnique({
      where: { code: data.code },
      select: { id: true, ownerUserId: true },
    })
    if (!room) throw new Error("Trip not found")
    await assertSeatInRoom(room)

    const settlement = await prisma.settlement.findFirst({
      where: { id: data.settlementId, roomId: room.id },
      select: { proofBytes: true, proofMimeType: true },
    })
    if (!settlement?.proofBytes || settlement.proofBytes.length === 0) {
      return null
    }

    const mimeType = settlement.proofMimeType ?? "image/jpeg"
    return {
      mimeType,
      base64: encodePaymentProof(settlement.proofBytes),
    }
  })

export const deleteSettlement = createServerFn({ method: "POST" })
  .middleware([signedIn])
  .validator((data: unknown) => parseOrThrow(deleteSettlementSchema, data))
  .handler(async ({ data }): Promise<{ settlementId: string }> => {
    limitWrites("delete-settlement")
    const room = await prisma.room.findUnique({
      where: { code: data.code },
      select: { id: true, kind: true, ownerUserId: true },
    })
    if (!room) throw new Error("Trip not found")
    await assertSeatInRoom(room)
    assertNotHousehold(room.kind)

    const existing = await prisma.settlement.findFirst({
      where: { id: data.settlementId, roomId: room.id },
      select: { id: true },
    })
    if (!existing) throw new Error("Settlement not found")

    await prisma.settlement.delete({ where: { id: data.settlementId } })
    return { settlementId: data.settlementId }
  })

export const deleteSettlements = createServerFn({ method: "POST" })
  .middleware([signedIn])
  .validator((data: unknown) => parseOrThrow(deleteSettlementsSchema, data))
  .handler(
    async ({
      data,
    }): Promise<{ items: Array<{ code: string; settlementId: string }> }> => {
      limitWrites("delete-settlement")
      await prisma.$transaction(async (tx) => {
        for (const item of data.items) {
          const room = await tx.room.findUnique({
            where: { code: item.code },
            select: { id: true, kind: true, ownerUserId: true },
          })
          if (!room) throw new Error("Trip not found")
          await assertSeatInRoom(room)
          assertNotHousehold(room.kind)
          const existing = await tx.settlement.findFirst({
            where: { id: item.settlementId, roomId: room.id },
            select: { id: true },
          })
          if (!existing) throw new Error("Settlement not found")
          await tx.settlement.delete({ where: { id: item.settlementId } })
        }
      })
      return { items: data.items }
    }
  )

export const calibrateRoomFx = createServerFn({ method: "POST" })
  .middleware([signedIn])
  .validator((data: unknown) => parseOrThrow(calibrateRoomFxSchema, data))
  .handler(async ({ data }): Promise<RoomDto> => {
    limitWrites("calibrate-room-fx")
    const room = await prisma.room.findUnique({
      where: { code: data.code },
      select: { id: true, kind: true, ownerUserId: true },
    })
    if (!room) throw new Error("Trip not found")
    await assertSeatInRoom(room)
    assertNotHousehold(room.kind)

    const samples: FxCalibrationSample[] = data.samples.map((sample) => {
      const next: FxCalibrationSample = {
        appCents: sample.appCents,
        bankCents: sample.bankCents,
      }
      if (sample.expenseId) next.expenseId = sample.expenseId
      return next
    })
    const fxAdjustmentBps = computeFxAdjustmentBps(samples)

    await prisma.room.update({
      where: { id: room.id },
      data: {
        fxAdjustmentBps,
        fxCalibrationSamples: samples,
      },
    })

    const updated = await loadRoomByCode(data.code)
    if (!updated) throw new Error("Trip not found")
    return updated
  })

export const listMyRooms = createServerFn({ method: "GET" })
  .middleware([signedIn])
  .handler(async (): Promise<OwnedRoomDto[]> => {
    const userId = await getAuthUserId()
    if (!userId) return []
    const mine: Prisma.RoomWhereInput = {
      OR: [
        { ownerUserId: userId },
        // Any room where this person has a seat: trips and bills too,
        // so they don't depend on this device's recent list.
        { members: { some: { userId } } },
      ],
      hides: { none: { userId } },
    }
    const select = {
      id: true,
      code: true,
      name: true,
      kind: true,
      createdAt: true,
      currency: true,
      ownerUserId: true,
      members: { where: { userId }, select: { id: true }, take: 1 },
    } satisfies Prisma.RoomSelect
    // Houses are pinned on Home, so newer bills and trips never push them out.
    const [houses, billsAndTrips] = await Promise.all([
      prisma.room.findMany({
        where: { ...mine, kind: "HOUSEHOLD" },
        orderBy: { createdAt: "desc" },
        select,
      }),
      prisma.room.findMany({
        where: { ...mine, kind: { not: "HOUSEHOLD" } },
        orderBy: { createdAt: "desc" },
        take: 40,
        select,
      }),
    ])
    const rooms = [...houses, ...billsAndTrips]
    const householdIds = rooms
      .filter((room) => parseRoomKind(room.kind) === "HOUSEHOLD")
      .map((room) => room.id)
    const ledgers =
      householdIds.length === 0
        ? []
        : await prisma.room.findMany({
            where: { id: { in: householdIds } },
            select: {
              id: true,
              members: {
                select: {
                  id: true,
                  name: true,
                  userId: true,
                  isGuest: true,
                  joinedOn: true,
                  leftOn: true,
                },
              },
              expenses: {
                select: {
                  paidById: true,
                  isPersonal: true,
                  shares: {
                    select: { memberId: true, amountCents: true },
                  },
                },
              },
              settlements: {
                select: {
                  fromMemberId: true,
                  toMemberId: true,
                  amountCents: true,
                },
              },
            },
          })
    const ledgerById = new Map(ledgers.map((row) => [row.id, row]))
    return rooms.map((room) => {
      const kind = parseRoomKind(room.kind)
      const owned = room.ownerUserId === userId
      const base = {
        code: room.code,
        name: room.name,
        kind,
        createdAt: room.createdAt.toISOString(),
        owned,
        ...(room.members[0] ? { memberId: room.members[0].id } : {}),
      }
      if (kind !== "HOUSEHOLD") return base
      const ledger = ledgerById.get(room.id)
      const members = ledger?.members ?? []
      const viewer = resolveHouseViewer({
        ownerUserId: room.ownerUserId,
        members,
        authUserId: userId,
      })
      const house = {
        ...base,
        currency: room.currency,
        housemateCount: members.filter((member) => !member.isGuest).length,
        viewerRole: viewer.role,
      }
      if (!ledger || !viewer.memberId) return house
      return {
        ...house,
        balanceCents: houseNetFromRows(
          ledger.members,
          ledger.expenses,
          ledger.settlements,
          viewer.memberId
        ),
      }
    })
  })

export const linkMySeats = createServerFn({ method: "POST" })
  .middleware([signedIn])
  .handler(async ({ context }): Promise<{ linked: number }> => {
    const linked = await linkPendingSeatsForUser(context.userId)
    return { linked }
  })

export const listMySettleLines = createServerFn({ method: "GET" })
  .middleware([signedIn])
  .handler(async ({ context }): Promise<DinnerSettleLine[]> => {
    const userId = context.userId
    const mine: Prisma.RoomWhereInput = {
      members: { some: { userId } },
      hides: { none: { userId } },
    }
    // The same rooms Home lists: every house, and the newest bills and trips.
    const [houses, billsAndTrips] = await Promise.all([
      prisma.room.findMany({
        where: { ...mine, kind: "HOUSEHOLD" },
        orderBy: { createdAt: "desc" },
        select: roomDetailSelect,
      }),
      prisma.room.findMany({
        where: { ...mine, kind: { not: "HOUSEHOLD" } },
        orderBy: { createdAt: "desc" },
        take: 40,
        select: roomDetailSelect,
      }),
    ])
    const rooms = [...houses, ...billsAndTrips]
    const profileByUser = await loadPayProfiles(
      rooms.flatMap((room) => room.members.map((member) => member.userId))
    )
    const lines: DinnerSettleLine[] = []
    for (const room of rooms) {
      const seat = room.members.find((member) => member.userId === userId)
      if (!seat) continue
      const line = dinnerSettleLine(
        roomRowToDto(room, userId, profileByUser),
        seat.id
      )
      if (line) lines.push(line)
    }
    return lines
  })

export const listHiddenRoomCodes = createServerFn({ method: "GET" })
  .middleware([signedIn])
  .handler(async (): Promise<string[]> => {
    const userId = await getAuthUserId()
    if (!userId) return []
    const rows = await prisma.roomHide.findMany({
      where: { userId },
      select: { room: { select: { code: true } } },
    })
    return rows.map((row) => row.room.code)
  })

export const hideRoom = createServerFn({ method: "POST" })
  .middleware([signedIn])
  .validator((data: unknown) => parseOrThrow(hideRoomSchema, data))
  .handler(async ({ data }): Promise<{ code: string }> => {
    limitWrites("hide-room")
    const userId = await getAuthUserId()
    if (!userId) {
      throw new Error("Sign in to hide this on every device")
    }
    const room = await prisma.room.findUnique({ where: { code: data.code } })
    if (!room) throw new Error("Trip not found")
    if (room.ownerUserId && room.ownerUserId === userId) {
      throw new Error("You started this. Delete it instead of hiding it.")
    }
    await prisma.roomHide.upsert({
      where: { userId_roomId: { userId, roomId: room.id } },
      create: { userId, roomId: room.id },
      update: {},
    })
    return { code: room.code }
  })

export const deleteRoom = createServerFn({ method: "POST" })
  .middleware([signedIn])
  .validator((data: unknown) => parseOrThrow(deleteRoomSchema, data))
  .handler(async ({ data }): Promise<{ code: string }> => {
    limitWrites("delete-room")
    const userId = await getAuthUserId()
    if (!userId) {
      throw new Error("Sign in to delete this")
    }
    const room = await prisma.room.findUnique({ where: { code: data.code } })
    if (!room) throw new Error("Trip not found")
    if (room.ownerUserId !== userId) {
      throw new Error("Only the person who started this can delete it")
    }

    await prisma.$transaction(async (tx) => {
      await tx.check.deleteMany({ where: { roomId: room.id } })
      await tx.expense.deleteMany({ where: { roomId: room.id } })
      await tx.settlement.deleteMany({ where: { roomId: room.id } })
      await tx.recurringTemplate.deleteMany({ where: { roomId: room.id } })
      await tx.member.deleteMany({ where: { roomId: room.id } })
      await tx.room.delete({ where: { id: room.id } })
    })
    return { code: room.code }
  })
