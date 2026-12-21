import { createServerFn } from "@tanstack/react-start"

import { signedIn } from "@/server/signed-in"
import { getRequestHeader } from "@tanstack/react-start/server"
import type { ZodType } from "zod"

import {
  alreadyInHouseMessage,
  resolveHouseViewer,
  spotClaimedMessage,
} from "@/lib/house-actor"
import { buildExpenseShares } from "@/lib/expense-shares"
import { houseNetFromRows, memberHasHouseLedger } from "@/lib/house-ledger"
import {
  addMonths,
  formatMonth,
  isMovedOutOn,
  isoDateFromUtc,
  isoDateToUtc,
  localIsoDate,
  monthEnd,
  monthKey,
  monthStart,
  stayOverlapsMonth,
} from "@/lib/house-month"
import {
  encodePaymentProof,
  paymentProofBytesFromPayload,
} from "@/lib/payment-proof"
import {
  canAddCharge,
  canConfirmDue,
  canCreateTemplate,
  canDeletePayment,
  canEditCharge,
  canEditTemplate,
  canManagePeople,
  canRecordPayment,
  canSetMemberDates,
  canTransferHouse,
  canUndoSkip,
  guestsCantAddChargesMessage,
  hasChargesMoveOutMessage,
  onlyAuthorOrOwnerCanEditMessage,
  transferBeforeMoveOutMessage,
} from "@/lib/house-permissions"
import { prisma } from "@/lib/prisma"
import { assertRateLimit } from "@/lib/rate-limit"
import { generateRoomCode } from "@/lib/room-code"
import { parseRoomKind } from "@/lib/room-kind"
import {
  addHouseChargeSchema,
  addHousePeopleSchema,
  archiveRecurringTemplateSchema,
  claimHouseGuestSchema,
  claimHousemateSchema,
  confirmDueChargeSchema,
  createHouseSchema,
  deleteHouseChargeSchema,
  deleteHousePaymentSchema,
  getHouseReceiptPhotoSchema,
  getHouseRowBalancesSchema,
  joinHouseAsGuestSchema,
  joinHouseAsHousemateSchema,
  recordHousePaymentSchema,
  saveRecurringTemplateSchema,
  skipDueChargeSchema,
  undoSkipDueSchema,
  removeHouseMemberSchema,
  renameHouseMemberSchema,
  setHouseMemberKindSchema,
  setHouseMemberStaySchema,
  transferHouseSchema,
  updateHouseChargeSchema,
} from "@/lib/schemas"
import type { CheckPayloadInput, SplitMode } from "@/lib/schemas"
import {
  accountSeatName,
  freeSeatName,
  getAuthUserId,
} from "@/server/auth-user.server"
import {
  itemizedExpenseShares,
  syncItemizedCheck,
} from "@/server/itemized-expense.server"
import { afterPeopleAdded, rememberJoiner } from "@/server/invites.server"
import {
  notifyHouseOwner,
  notifyNewExpense,
  notifyPayments,
} from "@/server/notifications.server"
import { getRoomByCode } from "@/server/rooms"
import type { RoomDto } from "@/server/rooms"

function parseOrThrow<T>(schema: ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data)
  if (!result.success) {
    throw new Error(result.error.issues[0]?.message ?? "Invalid input")
  }
  return result.data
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

function sameName(
  members: Array<{ name: string }>,
  name: string
): { name: string } | undefined {
  const needle = name.trim().toLowerCase()
  return members.find((member) => member.name.toLowerCase() === needle)
}

async function loadHouseRow(code: string) {
  const room = await prisma.room.findUnique({
    where: { code },
    include: {
      members: true,
      expenses: { include: { shares: { select: { memberId: true } } } },
      settlements: {
        select: { fromMemberId: true, toMemberId: true },
      },
      templates: { include: { shares: true } },
    },
  })
  if (!room || parseRoomKind(room.kind) !== "HOUSEHOLD") {
    throw new Error("House not found")
  }
  return room
}

async function resolveHouseContext(code: string, viewerMemberId?: string) {
  const house = await loadHouseRow(code)
  const authUserId = await getAuthUserId()
  const viewer = resolveHouseViewer({
    ownerUserId: house.ownerUserId,
    members: house.members,
    authUserId,
    viewerMemberId,
  })
  const actor = viewer.memberId
    ? (house.members.find((member) => member.id === viewer.memberId) ?? null)
    : null
  return { house, viewer, actor, authUserId }
}

async function reloadHouse(code: string, viewerMemberId?: string) {
  const room = await getRoomByCode({
    data: { code, ...(viewerMemberId ? { viewerMemberId } : {}) },
  })
  if (!room) throw new Error("House not found")
  return room
}

function onlyHousematesMessage(): string {
  return "Only housemates can add people"
}

function receiptFieldsFromPayload(receipt: {
  base64: string
  mimeType: "image/jpeg" | "image/png" | "image/webp"
}): { receiptBytes: Uint8Array<ArrayBuffer>; receiptMimeType: string } {
  const stored = paymentProofBytesFromPayload(receipt)
  return {
    receiptBytes: new Uint8Array(stored.bytes),
    receiptMimeType: stored.mimeType,
  }
}

function uniqueNames(names: string[]): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const name of names) {
    const trimmed = name.trim()
    if (!trimmed) continue
    const key = trimmed.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(trimmed)
  }
  return out
}

export const createHouse = createServerFn({ method: "POST" })
  .middleware([signedIn])
  .validator((data: unknown) => parseOrThrow(createHouseSchema, data))
  .handler(async ({ data }): Promise<RoomDto> => {
    limitWrites("create-house")
    const userId = await getAuthUserId()
    if (!userId) {
      throw new Error("Sign in to start a house")
    }

    const creatorName = await accountSeatName()
    const housemates = uniqueNames(data.housemateNames).filter(
      (name) => name.toLowerCase() !== creatorName.toLowerCase()
    )
    const joinedOn = isoDateToUtc(data.joinedOn ?? localIsoDate())

    for (let attempt = 0; attempt < 8; attempt += 1) {
      const code = generateRoomCode(7)
      try {
        const room = await prisma.room.create({
          data: {
            code,
            name: data.name,
            kind: "HOUSEHOLD",
            currency: data.currency,
            currencies: [data.currency],
            fxRates: {},
            ownerUserId: userId,
            members: {
              create: [
                {
                  name: creatorName,
                  userId,
                  isGuest: false,
                  joinedOn,
                },
                ...housemates.map((name) => ({
                  name,
                  isGuest: false,
                  joinedOn,
                })),
              ],
            },
          },
        })
        const seats = await prisma.member.findMany({
          where: { roomId: room.id, NOT: { userId } },
          select: { id: true, name: true },
        })
        await afterPeopleAdded({
          roomId: room.id,
          userId,
          added: seats,
          invites: data.invites,
        })
        const loaded = await getRoomByCode({ data: { code: room.code } })
        if (!loaded) throw new Error("Failed to load house")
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

export const claimHousemate = createServerFn({ method: "POST" })
  .middleware([signedIn])
  .validator((data: unknown) => parseOrThrow(claimHousemateSchema, data))
  .handler(async ({ data }): Promise<{ room: RoomDto; memberId: string }> => {
    limitWrites("claim-housemate")
    const userId = await getAuthUserId()
    if (!userId) {
      throw new Error("Sign in to claim this")
    }
    const house = await loadHouseRow(data.code)
    const existing = house.members.find((member) => member.userId === userId)
    if (existing) {
      throw new Error(alreadyInHouseMessage(existing.name))
    }
    const seat = house.members.find((member) => member.id === data.memberId)
    if (!seat || seat.isGuest) {
      throw new Error("House not found")
    }
    if (seat.userId) {
      throw new Error(spotClaimedMessage())
    }

    try {
      await prisma.member.update({
        where: { id: seat.id },
        data: { userId },
      })
    } catch (error) {
      const isUnique =
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        (error as { code: string }).code === "P2002"
      if (isUnique) {
        throw new Error(spotClaimedMessage())
      }
      throw error
    }
    await rememberJoiner({ memberId: seat.id, userId })

    const room = await getRoomByCode({
      data: { code: house.code, viewerMemberId: seat.id },
    })
    if (!room) throw new Error("House not found")
    return { room, memberId: seat.id }
  })

export const joinHouseAsHousemate = createServerFn({ method: "POST" })
  .middleware([signedIn])
  .validator((data: unknown) => parseOrThrow(joinHouseAsHousemateSchema, data))
  .handler(async ({ data }): Promise<{ room: RoomDto; memberId: string }> => {
    limitWrites("join-house-housemate")
    const userId = await getAuthUserId()
    if (!userId) {
      throw new Error("Sign in to claim this")
    }
    const house = await loadHouseRow(data.code)
    const existing = house.members.find((member) => member.userId === userId)
    if (existing) {
      throw new Error(alreadyInHouseMessage(existing.name))
    }
    const created = await prisma.member.create({
      data: {
        roomId: house.id,
        name: freeSeatName(
          await accountSeatName(),
          house.members.map((member) => member.name)
        ),
        userId,
        isGuest: false,
        joinedOn: isoDateToUtc(localIsoDate()),
      },
    })
    await rememberJoiner({ memberId: created.id, userId })
    const room = await getRoomByCode({
      data: { code: house.code, viewerMemberId: created.id },
    })
    if (!room) throw new Error("House not found")
    return { room, memberId: created.id }
  })

export const joinHouseAsGuest = createServerFn({ method: "POST" })
  .middleware([signedIn])
  .validator((data: unknown) => parseOrThrow(joinHouseAsGuestSchema, data))
  .handler(async ({ data }): Promise<{ room: RoomDto; memberId: string }> => {
    limitWrites("join-house-guest")
    const userId = await getAuthUserId()
    if (!userId) throw new Error("Sign in to claim this")
    const house = await loadHouseRow(data.code)
    const existing = house.members.find((member) => member.userId === userId)
    if (existing) {
      throw new Error(alreadyInHouseMessage(existing.name))
    }

    const created = await prisma.member.create({
      data: {
        roomId: house.id,
        name: freeSeatName(
          await accountSeatName(),
          house.members.map((member) => member.name)
        ),
        userId,
        isGuest: true,
        joinedOn: isoDateToUtc(localIsoDate()),
      },
    })
    await rememberJoiner({ memberId: created.id, userId })
    const room = await getRoomByCode({
      data: { code: house.code, viewerMemberId: created.id },
    })
    if (!room) throw new Error("House not found")
    return { room, memberId: created.id }
  })

export const claimHouseGuest = createServerFn({ method: "POST" })
  .middleware([signedIn])
  .validator((data: unknown) => parseOrThrow(claimHouseGuestSchema, data))
  .handler(async ({ data }): Promise<{ room: RoomDto; memberId: string }> => {
    limitWrites("claim-house-guest")
    const userId = await getAuthUserId()
    if (!userId) throw new Error("Sign in to claim this")
    const house = await loadHouseRow(data.code)
    const existing = house.members.find((member) => member.userId === userId)
    if (existing) {
      throw new Error(alreadyInHouseMessage(existing.name))
    }
    const seat = house.members.find((member) => member.id === data.memberId)
    if (!seat || !seat.isGuest) {
      throw new Error("House not found")
    }
    if (seat.userId) throw new Error(spotClaimedMessage())
    const linked = await prisma.member.updateMany({
      where: { id: seat.id, userId: null },
      data: { userId },
    })
    if (linked.count === 0) throw new Error(spotClaimedMessage())
    await rememberJoiner({ memberId: seat.id, userId })
    const room = await getRoomByCode({
      data: { code: house.code, viewerMemberId: seat.id },
    })
    if (!room) throw new Error("House not found")
    return { room, memberId: seat.id }
  })

export const addHousePeople = createServerFn({ method: "POST" })
  .middleware([signedIn])
  .validator((data: unknown) => parseOrThrow(addHousePeopleSchema, data))
  .handler(async ({ data }): Promise<RoomDto> => {
    limitWrites("add-house-people")
    const { house, viewer } = await resolveHouseContext(
      data.code,
      data.viewerMemberId
    )
    if (!canManagePeople(viewer.role)) {
      throw new Error(onlyHousematesMessage())
    }
    const names = uniqueNames(data.names)
    if (names.length === 0) throw new Error("Add a name")
    for (const name of names) {
      if (sameName(house.members, name)) {
        throw new Error("That name is already in this house")
      }
    }
    const joinedOn = isoDateToUtc(localIsoDate())
    const created = await prisma.member.createManyAndReturn({
      data: names.map((name) => ({
        roomId: house.id,
        name,
        isGuest: data.isGuest,
        joinedOn,
      })),
      select: { id: true, name: true },
    })
    await afterPeopleAdded({
      roomId: house.id,
      userId: await getAuthUserId(),
      added: created,
      invites: data.invites,
    })
    return reloadHouse(house.code, data.viewerMemberId)
  })

export const renameHouseMember = createServerFn({ method: "POST" })
  .middleware([signedIn])
  .validator((data: unknown) => parseOrThrow(renameHouseMemberSchema, data))
  .handler(async ({ data }): Promise<RoomDto> => {
    limitWrites("rename-house-member")
    const { house, viewer, actor } = await resolveHouseContext(
      data.code,
      data.viewerMemberId
    )
    const target = house.members.find((member) => member.id === data.memberId)
    if (!target) throw new Error("Person not found")
    const self = actor?.id === target.id
    if (!self && !canManagePeople(viewer.role)) {
      throw new Error(onlyHousematesMessage())
    }
    if (!self && target.userId) {
      throw new Error("They've claimed this spot.")
    }
    if (
      house.members.some(
        (member) =>
          member.id !== target.id &&
          member.name.toLowerCase() === data.name.toLowerCase()
      )
    ) {
      throw new Error("That name is already in this house")
    }
    if (target.name !== data.name) {
      await prisma.member.update({
        where: { id: target.id },
        data: { name: data.name },
      })
    }
    return reloadHouse(house.code, data.viewerMemberId)
  })

export const setHouseMemberStay = createServerFn({ method: "POST" })
  .middleware([signedIn])
  .validator((data: unknown) => parseOrThrow(setHouseMemberStaySchema, data))
  .handler(async ({ data }): Promise<RoomDto> => {
    limitWrites("set-house-stay")
    const { house, viewer, actor } = await resolveHouseContext(
      data.code,
      data.viewerMemberId
    )
    const target = house.members.find((member) => member.id === data.memberId)
    if (!target) throw new Error("Person not found")
    if (!canSetMemberDates(viewer.role, actor?.id ?? null, target.id)) {
      throw new Error(onlyHousematesMessage())
    }
    const nextJoined =
      data.joinedOn === undefined
        ? target.joinedOn
        : data.joinedOn
          ? isoDateToUtc(data.joinedOn)
          : null
    const nextLeft =
      data.leftOn === undefined
        ? target.leftOn
        : data.leftOn
          ? isoDateToUtc(data.leftOn)
          : null
    const previousLeft = target.leftOn
      ? target.leftOn.toISOString().slice(0, 10)
      : null
    const leaving =
      data.leftOn !== undefined &&
      data.leftOn != null &&
      data.leftOn !== previousLeft
    const targetIsOwner = Boolean(
      house.ownerUserId && target.userId && target.userId === house.ownerUserId
    )
    if (leaving && targetIsOwner) {
      throw new Error(transferBeforeMoveOutMessage())
    }
    if (nextJoined && nextLeft && nextLeft < nextJoined) {
      throw new Error("Moved out can't be before they moved in")
    }
    await prisma.member.update({
      where: { id: target.id },
      data: {
        ...(data.joinedOn !== undefined ? { joinedOn: nextJoined } : {}),
        ...(data.leftOn !== undefined ? { leftOn: nextLeft } : {}),
      },
    })
    return reloadHouse(house.code, data.viewerMemberId)
  })

export const setHouseMemberKind = createServerFn({ method: "POST" })
  .middleware([signedIn])
  .validator((data: unknown) => parseOrThrow(setHouseMemberKindSchema, data))
  .handler(async ({ data }): Promise<RoomDto> => {
    limitWrites("set-house-kind")
    const { house, viewer } = await resolveHouseContext(
      data.code,
      data.viewerMemberId
    )
    if (!canManagePeople(viewer.role)) {
      throw new Error(onlyHousematesMessage())
    }
    const target = house.members.find((member) => member.id === data.memberId)
    if (!target) throw new Error("Person not found")
    if (target.userId && data.isGuest) {
      throw new Error("They've claimed this spot.")
    }
    const targetIsOwner = Boolean(
      house.ownerUserId && target.userId && target.userId === house.ownerUserId
    )
    if (targetIsOwner) {
      throw new Error(transferBeforeMoveOutMessage())
    }
    await prisma.member.update({
      where: { id: target.id },
      data: { isGuest: data.isGuest },
    })
    return reloadHouse(house.code, data.viewerMemberId)
  })

export const removeHouseMember = createServerFn({ method: "POST" })
  .middleware([signedIn])
  .validator((data: unknown) => parseOrThrow(removeHouseMemberSchema, data))
  .handler(async ({ data }): Promise<RoomDto> => {
    limitWrites("remove-house-member")
    const { house, viewer, actor } = await resolveHouseContext(
      data.code,
      data.viewerMemberId
    )
    if (!canManagePeople(viewer.role)) {
      throw new Error(onlyHousematesMessage())
    }
    const target = house.members.find((member) => member.id === data.memberId)
    if (!target) throw new Error("Person not found")
    if (actor?.id === target.id) {
      throw new Error("That's you")
    }
    const targetIsOwner = Boolean(
      house.ownerUserId && target.userId && target.userId === house.ownerUserId
    )
    if (targetIsOwner) {
      throw new Error(transferBeforeMoveOutMessage())
    }
    const onLedger = memberHasHouseLedger(target.id, {
      expenses: house.expenses,
      settlements: house.settlements,
      templates: house.templates,
    })
    if (onLedger || target.userId) {
      throw new Error(hasChargesMoveOutMessage(target.name))
    }
    await prisma.member.delete({ where: { id: target.id } })
    return reloadHouse(house.code, data.viewerMemberId)
  })

export const transferHouse = createServerFn({ method: "POST" })
  .middleware([signedIn])
  .validator((data: unknown) => parseOrThrow(transferHouseSchema, data))
  .handler(async ({ data }): Promise<RoomDto> => {
    limitWrites("transfer-house")
    const { house, viewer } = await resolveHouseContext(
      data.code,
      data.viewerMemberId
    )
    if (!canTransferHouse(viewer.role)) {
      throw new Error("Only the person who started this can transfer it")
    }
    const target = house.members.find((member) => member.id === data.toMemberId)
    if (!target?.userId || target.isGuest) {
      throw new Error("Pick a housemate who has claimed their spot")
    }
    if (isMovedOutOn(target.leftOn, localIsoDate())) {
      throw new Error("Pick a housemate who has claimed their spot")
    }
    await prisma.room.update({
      where: { id: house.id },
      data: { ownerUserId: target.userId },
    })
    await notifyHouseOwner({
      roomId: house.id,
      toUserId: target.userId,
      actorUserId: await getAuthUserId(),
    })
    return reloadHouse(house.code, data.viewerMemberId)
  })

function assertChargeStay(
  members: Array<{
    id: string
    name: string
    joinedOn: Date | null
    leftOn: Date | null
  }>,
  paidById: string,
  splits: Array<{ memberId: string }>,
  periodMonth: string
) {
  const byId = new Map(members.map((member) => [member.id, member]))
  const involved = new Set([paidById, ...splits.map((split) => split.memberId)])
  for (const memberId of involved) {
    const member = byId.get(memberId)
    if (!member) throw new Error("Person not found")
    const joinedOn = member.joinedOn ? isoDateFromUtc(member.joinedOn) : null
    const leftOn = member.leftOn ? isoDateFromUtc(member.leftOn) : null
    if (leftOn && leftOn < monthStart(periodMonth)) {
      throw new Error(
        `${member.name} moved out before ${formatMonth(periodMonth)}`
      )
    }
    if (
      !stayOverlapsMonth({ joinedOn, leftOn }, periodMonth) &&
      joinedOn &&
      joinedOn > monthEnd(periodMonth)
    ) {
      throw new Error(
        `${member.name} wasn't in the house in ${formatMonth(periodMonth)}`
      )
    }
  }
}

/** A charge split by item takes its total and shares from the ticket. */
function itemizedChargeWrite(
  data: {
    amountCents: number
    splitMode: SplitMode
    splits: Array<{ memberId: string; weight?: number; amountCents?: number }>
    itemized?: CheckPayloadInput
  },
  members: Array<{ id: string }>
): {
  amountCents: number
  splitMode: SplitMode
  splits: Array<{ memberId: string; weight?: number; amountCents?: number }>
} {
  if (!data.itemized) return data
  return itemizedExpenseShares(
    data.itemized,
    new Set(members.map((member) => member.id))
  )
}

export const addHouseCharge = createServerFn({ method: "POST" })
  .middleware([signedIn])
  .validator((data: unknown) => parseOrThrow(addHouseChargeSchema, data))
  .handler(async ({ data }): Promise<RoomDto> => {
    limitWrites("add-house-charge")
    const { house, viewer, actor } = await resolveHouseContext(
      data.code,
      data.viewerMemberId
    )
    if (!actor || !canAddCharge(viewer.role)) {
      throw new Error(guestsCantAddChargesMessage())
    }
    const write = itemizedChargeWrite(data, house.members)
    assertChargeStay(
      house.members,
      data.paidById,
      write.splits,
      data.periodMonth
    )
    const { splitMode, shares } = buildExpenseShares({
      paidById: data.paidById,
      amountCents: write.amountCents,
      splitMode: write.splitMode,
      isPersonal: false,
      splits: write.splits,
    })
    const minSort = await prisma.expense.aggregate({
      where: { roomId: house.id },
      _min: { sortIndex: true },
    })
    const sortIndex =
      minSort._min.sortIndex == null ? 0 : minSort._min.sortIndex - 1
    const charge = await prisma.$transaction(async (tx) => {
      const created = await tx.expense.create({
        data: {
          roomId: house.id,
          title: data.title,
          amountCents: write.amountCents,
          category: data.category,
          currency: house.currency,
          splitMode,
          isPersonal: false,
          paidById: data.paidById,
          sortIndex,
          periodMonth: data.periodMonth,
          paidOn: isoDateToUtc(data.paidOn),
          createdByMemberId: actor.id,
          ...(data.receipt ? receiptFieldsFromPayload(data.receipt) : {}),
          shares: {
            create: shares.map((share) => ({
              memberId: share.memberId,
              amountCents: share.amountCents,
              weight: share.weight,
            })),
          },
        },
      })
      if (data.itemized) {
        await syncItemizedCheck(tx, {
          roomId: house.id,
          expenseId: created.id,
          title: data.title,
          currency: house.currency,
          paidById: data.paidById,
          payload: data.itemized,
        })
      }
      return created
    })
    await notifyNewExpense({
      expenseId: charge.id,
      actorUserId: actor.userId,
    })
    return reloadHouse(house.code, data.viewerMemberId)
  })

export const updateHouseCharge = createServerFn({ method: "POST" })
  .middleware([signedIn])
  .validator((data: unknown) => parseOrThrow(updateHouseChargeSchema, data))
  .handler(async ({ data }): Promise<RoomDto> => {
    limitWrites("update-house-charge")
    const { house, viewer, actor } = await resolveHouseContext(
      data.code,
      data.viewerMemberId
    )
    const existing = house.expenses.find((row) => row.id === data.expenseId)
    if (!existing) throw new Error("Charge not found")
    const isAuthor = Boolean(actor && existing.createdByMemberId === actor.id)
    if (!actor || !canEditCharge(viewer.role, isAuthor)) {
      const author =
        house.members.find((member) => member.id === existing.createdByMemberId)
          ?.name ?? "the author"
      throw new Error(onlyAuthorOrOwnerCanEditMessage(author))
    }
    const write = itemizedChargeWrite(data, house.members)
    assertChargeStay(
      house.members,
      data.paidById,
      write.splits,
      data.periodMonth
    )
    const { splitMode, shares } = buildExpenseShares({
      paidById: data.paidById,
      amountCents: write.amountCents,
      splitMode: write.splitMode,
      isPersonal: false,
      splits: write.splits,
    })
    await prisma.$transaction(async (tx) => {
      await tx.expenseShare.deleteMany({ where: { expenseId: existing.id } })
      await syncItemizedCheck(tx, {
        roomId: house.id,
        expenseId: existing.id,
        title: data.title,
        currency: house.currency,
        paidById: data.paidById,
        payload: data.itemized ?? null,
      })
      await tx.expense.update({
        where: { id: existing.id },
        data: {
          title: data.title,
          amountCents: write.amountCents,
          category: data.category,
          currency: house.currency,
          splitMode,
          isPersonal: false,
          paidById: data.paidById,
          periodMonth: data.periodMonth,
          paidOn: isoDateToUtc(data.paidOn),
          ...(data.receipt ? receiptFieldsFromPayload(data.receipt) : {}),
          shares: {
            create: shares.map((share) => ({
              memberId: share.memberId,
              amountCents: share.amountCents,
              weight: share.weight,
            })),
          },
        },
      })
    })
    return reloadHouse(house.code, data.viewerMemberId)
  })

export const deleteHouseCharge = createServerFn({ method: "POST" })
  .middleware([signedIn])
  .validator((data: unknown) => parseOrThrow(deleteHouseChargeSchema, data))
  .handler(async ({ data }): Promise<RoomDto> => {
    limitWrites("delete-house-charge")
    const { house, viewer, actor } = await resolveHouseContext(
      data.code,
      data.viewerMemberId
    )
    const existing = house.expenses.find((row) => row.id === data.expenseId)
    if (!existing) throw new Error("Charge not found")
    const isAuthor = Boolean(actor && existing.createdByMemberId === actor.id)
    if (!actor || !canEditCharge(viewer.role, isAuthor)) {
      const author =
        house.members.find((member) => member.id === existing.createdByMemberId)
          ?.name ?? "the author"
      throw new Error(onlyAuthorOrOwnerCanEditMessage(author))
    }
    await prisma.$transaction([
      prisma.check.deleteMany({ where: { expenseId: existing.id } }),
      prisma.expense.delete({ where: { id: existing.id } }),
    ])
    return reloadHouse(house.code, data.viewerMemberId)
  })

export const recordHousePayment = createServerFn({ method: "POST" })
  .middleware([signedIn])
  .validator((data: unknown) => parseOrThrow(recordHousePaymentSchema, data))
  .handler(async ({ data }): Promise<RoomDto> => {
    limitWrites("record-house-payment")
    const { house, viewer, actor } = await resolveHouseContext(
      data.code,
      data.viewerMemberId
    )
    if (
      !actor ||
      !canRecordPayment(
        viewer.role,
        actor.id,
        data.fromMemberId,
        data.toMemberId
      )
    ) {
      throw new Error("You can only record a payment you're part of")
    }
    if (data.fromMemberId === data.toMemberId) {
      throw new Error("Pick two different people")
    }
    const memberIds = new Set(house.members.map((member) => member.id))
    if (!memberIds.has(data.fromMemberId) || !memberIds.has(data.toMemberId)) {
      throw new Error("Person not found")
    }
    let proof:
      { proofBytes: Uint8Array<ArrayBuffer>; proofMimeType: string } | undefined
    if (data.proof) {
      const stored = paymentProofBytesFromPayload(data.proof)
      proof = {
        proofBytes: new Uint8Array(stored.bytes),
        proofMimeType: stored.mimeType,
      }
    }
    const payment = await prisma.settlement.create({
      data: {
        roomId: house.id,
        fromMemberId: data.fromMemberId,
        toMemberId: data.toMemberId,
        amountCents: data.amountCents,
        currency: house.currency,
        createdByMemberId: actor.id,
        ...proof,
      },
    })
    await notifyPayments({
      settlementIds: [payment.id],
      actorUserId: actor.userId,
    })
    return reloadHouse(house.code, data.viewerMemberId)
  })

export const deleteHousePayment = createServerFn({ method: "POST" })
  .middleware([signedIn])
  .validator((data: unknown) => parseOrThrow(deleteHousePaymentSchema, data))
  .handler(async ({ data }): Promise<RoomDto> => {
    limitWrites("delete-house-payment")
    const { house, viewer, actor } = await resolveHouseContext(
      data.code,
      data.viewerMemberId
    )
    const existing = await prisma.settlement.findFirst({
      where: { id: data.settlementId, roomId: house.id },
      select: {
        id: true,
        createdByMemberId: true,
        toMemberId: true,
      },
    })
    if (!existing) throw new Error("Payment not found")
    if (
      !actor ||
      !canDeletePayment(
        viewer.role,
        actor.id,
        existing.createdByMemberId,
        existing.toMemberId
      )
    ) {
      throw new Error("You can't undo this payment")
    }
    await prisma.settlement.delete({ where: { id: existing.id } })
    return reloadHouse(house.code, data.viewerMemberId)
  })

function isUniqueConstraint(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code: string }).code === "P2002"
  )
}

function assertPeriodAllowed(startMonth: string, periodMonth: string) {
  const latest = addMonths(monthKey(), 1)
  if (periodMonth < startMonth || periodMonth > latest) {
    throw new Error(`That month isn't due yet`)
  }
}

export const saveRecurringTemplate = createServerFn({ method: "POST" })
  .middleware([signedIn])
  .validator((data: unknown) => parseOrThrow(saveRecurringTemplateSchema, data))
  .handler(async ({ data }): Promise<RoomDto> => {
    limitWrites("save-recurring-template")
    const { house, viewer, actor } = await resolveHouseContext(
      data.code,
      data.viewerMemberId
    )
    const existing = data.templateId
      ? house.templates.find((row) => row.id === data.templateId)
      : null
    if (data.templateId && !existing) throw new Error("Template not found")
    const isAuthor = Boolean(
      actor && existing && existing.createdByMemberId === actor.id
    )
    if (!actor) {
      throw new Error(guestsCantAddChargesMessage())
    }
    if (existing) {
      if (!canEditTemplate(viewer.role, isAuthor)) {
        throw new Error("Only the author or the owner can edit this")
      }
    } else if (!canCreateTemplate(viewer.role)) {
      throw new Error(guestsCantAddChargesMessage())
    }
    assertChargeStay(house.members, data.paidById, data.splits, data.startMonth)
    const amountCents = data.kind === "VARIABLE" ? null : data.amountCents
    const shareData = data.splits.map((split) => ({
      memberId: split.memberId,
      weight: data.splitMode === "PARTS" ? (split.weight ?? 0) : null,
      amountCents:
        data.splitMode === "AMOUNT" ? (split.amountCents ?? 0) : null,
    }))
    if (existing) {
      await prisma.$transaction(async (tx) => {
        await tx.recurringShare.deleteMany({
          where: { templateId: existing.id },
        })
        await tx.recurringTemplate.update({
          where: { id: existing.id },
          data: {
            title: data.title,
            category: data.category,
            kind: data.kind,
            amountCents,
            dueDay: data.dueDay,
            paidById: data.paidById,
            splitMode: data.splitMode,
            startMonth: data.startMonth,
            shares: { create: shareData },
          },
        })
      })
    } else {
      await prisma.recurringTemplate.create({
        data: {
          roomId: house.id,
          title: data.title,
          category: data.category,
          kind: data.kind,
          amountCents,
          dueDay: data.dueDay,
          paidById: data.paidById,
          splitMode: data.splitMode,
          startMonth: data.startMonth,
          createdByMemberId: actor.id,
          shares: { create: shareData },
        },
      })
    }
    return reloadHouse(house.code, data.viewerMemberId)
  })

export const archiveRecurringTemplate = createServerFn({ method: "POST" })
  .middleware([signedIn])
  .validator((data: unknown) =>
    parseOrThrow(archiveRecurringTemplateSchema, data)
  )
  .handler(async ({ data }): Promise<RoomDto> => {
    limitWrites("archive-recurring-template")
    const { house, viewer, actor } = await resolveHouseContext(
      data.code,
      data.viewerMemberId
    )
    const existing = house.templates.find((row) => row.id === data.templateId)
    if (!existing) throw new Error("Template not found")
    const isAuthor = Boolean(actor && existing.createdByMemberId === actor.id)
    if (!actor || !canEditTemplate(viewer.role, isAuthor)) {
      throw new Error("Only the author or the owner can edit this")
    }
    await prisma.recurringTemplate.update({
      where: { id: existing.id },
      data: { archivedAt: new Date() },
    })
    return reloadHouse(house.code, data.viewerMemberId)
  })

export const confirmDueCharge = createServerFn({ method: "POST" })
  .middleware([signedIn])
  .validator((data: unknown) => parseOrThrow(confirmDueChargeSchema, data))
  .handler(async ({ data }): Promise<RoomDto> => {
    limitWrites("confirm-due-charge")
    const { house, viewer, actor } = await resolveHouseContext(
      data.code,
      data.viewerMemberId
    )
    if (!actor || !canConfirmDue(viewer.role)) {
      throw new Error(guestsCantAddChargesMessage())
    }
    const template = house.templates.find((row) => row.id === data.templateId)
    if (!template || template.archivedAt) {
      throw new Error("Template not found")
    }
    assertPeriodAllowed(template.startMonth, data.periodMonth)
    const title = data.title?.trim() || template.title
    const category = data.category ?? template.category
    const paidById = data.paidById ?? template.paidById
    const paidOn = data.paidOn ?? localIsoDate()
    const splitMode = data.splitMode ?? template.splitMode
    const amountCents =
      data.amountCents ??
      (template.kind === "VARIABLE" ? null : template.amountCents)
    if (amountCents == null || amountCents <= 0) {
      throw new Error("Enter a valid amount")
    }
    const splits =
      data.splits ??
      template.shares
        .filter((share) => {
          const member = house.members.find((row) => row.id === share.memberId)
          if (!member) return false
          const joinedOn = member.joinedOn
            ? isoDateFromUtc(member.joinedOn)
            : null
          const leftOn = member.leftOn ? isoDateFromUtc(member.leftOn) : null
          return stayOverlapsMonth({ joinedOn, leftOn }, data.periodMonth)
        })
        .map((share) => ({
          memberId: share.memberId,
          weight: share.weight ?? undefined,
          amountCents: share.amountCents ?? undefined,
        }))
    if (splits.length === 0) {
      throw new Error("Pick at least one person")
    }
    assertChargeStay(house.members, paidById, splits, data.periodMonth)
    const built = buildExpenseShares({
      paidById,
      amountCents,
      splitMode:
        splitMode === "PARTS" || splitMode === "AMOUNT" ? splitMode : "EQUAL",
      isPersonal: false,
      splits,
    })
    const minSort = await prisma.expense.aggregate({
      where: { roomId: house.id },
      _min: { sortIndex: true },
    })
    const sortIndex =
      minSort._min.sortIndex == null ? 0 : minSort._min.sortIndex - 1
    try {
      await prisma.$transaction(async (tx) => {
        const expense = await tx.expense.create({
          data: {
            roomId: house.id,
            title,
            amountCents,
            category,
            currency: house.currency,
            splitMode: built.splitMode,
            isPersonal: false,
            paidById,
            sortIndex,
            periodMonth: data.periodMonth,
            paidOn: isoDateToUtc(paidOn),
            createdByMemberId: actor.id,
            ...(data.receipt ? receiptFieldsFromPayload(data.receipt) : {}),
            shares: {
              create: built.shares.map((share) => ({
                memberId: share.memberId,
                amountCents: share.amountCents,
                weight: share.weight,
              })),
            },
          },
        })
        await tx.recurringOccurrence.create({
          data: {
            templateId: template.id,
            periodMonth: data.periodMonth,
            status: "CONFIRMED",
            expenseId: expense.id,
            createdByMemberId: actor.id,
          },
        })
      })
    } catch (error) {
      if (!isUniqueConstraint(error)) throw error
    }
    return reloadHouse(house.code, data.viewerMemberId)
  })

export const skipDueCharge = createServerFn({ method: "POST" })
  .middleware([signedIn])
  .validator((data: unknown) => parseOrThrow(skipDueChargeSchema, data))
  .handler(async ({ data }): Promise<RoomDto> => {
    limitWrites("skip-due-charge")
    const { house, viewer, actor } = await resolveHouseContext(
      data.code,
      data.viewerMemberId
    )
    if (!actor || !canConfirmDue(viewer.role)) {
      throw new Error(guestsCantAddChargesMessage())
    }
    const template = house.templates.find((row) => row.id === data.templateId)
    if (!template || template.archivedAt) {
      throw new Error("Template not found")
    }
    assertPeriodAllowed(template.startMonth, data.periodMonth)
    try {
      await prisma.recurringOccurrence.create({
        data: {
          templateId: template.id,
          periodMonth: data.periodMonth,
          status: "SKIPPED",
          createdByMemberId: actor.id,
        },
      })
    } catch (error) {
      if (!isUniqueConstraint(error)) throw error
    }
    return reloadHouse(house.code, data.viewerMemberId)
  })

export const undoSkipDue = createServerFn({ method: "POST" })
  .middleware([signedIn])
  .validator((data: unknown) => parseOrThrow(undoSkipDueSchema, data))
  .handler(async ({ data }): Promise<RoomDto> => {
    limitWrites("undo-skip-due")
    const { house, viewer, actor } = await resolveHouseContext(
      data.code,
      data.viewerMemberId
    )
    if (!actor || !canUndoSkip(viewer.role)) {
      throw new Error(guestsCantAddChargesMessage())
    }
    await prisma.recurringOccurrence.deleteMany({
      where: {
        templateId: data.templateId,
        periodMonth: data.periodMonth,
        status: "SKIPPED",
        template: { roomId: house.id },
      },
    })
    return reloadHouse(house.code, data.viewerMemberId)
  })

export type HouseRowBalanceDto = {
  code: string
  currency: string
  /** null when this is a housemate seat and the viewer is signed out. */
  balanceCents: number | null
}

export const getHouseRowBalances = createServerFn({ method: "POST" })
  .middleware([signedIn])
  .validator((data: unknown) => parseOrThrow(getHouseRowBalancesSchema, data))
  .handler(async ({ data }): Promise<{ items: HouseRowBalanceDto[] }> => {
    if (data.items.length === 0) return { items: [] }
    const codes = [...new Set(data.items.map((item) => item.code))]
    const rooms = await prisma.room.findMany({
      where: { code: { in: codes }, kind: "HOUSEHOLD" },
      select: {
        code: true,
        currency: true,
        ownerUserId: true,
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
            shares: { select: { memberId: true, amountCents: true } },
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
    const byCode = new Map(rooms.map((room) => [room.code, room]))
    const authUserId = await getAuthUserId()
    const items: HouseRowBalanceDto[] = []
    for (const item of data.items) {
      const room = byCode.get(item.code)
      if (!room) continue
      const viewer = resolveHouseViewer({
        ownerUserId: room.ownerUserId,
        members: room.members,
        authUserId,
        viewerMemberId: item.memberId,
      })
      if (viewer.memberId) {
        items.push({
          code: room.code,
          currency: room.currency,
          balanceCents: houseNetFromRows(
            room.members,
            room.expenses,
            room.settlements,
            viewer.memberId
          ),
        })
        continue
      }
      const requested = room.members.find(
        (member) => member.id === item.memberId
      )
      if (requested && !requested.isGuest) {
        items.push({
          code: room.code,
          currency: room.currency,
          balanceCents: null,
        })
      }
    }
    return { items }
  })

export const getHouseReceiptPhoto = createServerFn({ method: "GET" })
  .middleware([signedIn])
  .validator((data: unknown) => parseOrThrow(getHouseReceiptPhotoSchema, data))
  .handler(
    async ({ data }): Promise<{ mimeType: string; base64: string } | null> => {
      assertRateLimit(`proof:ip:${clientIp()}`, {
        limit: 60,
        windowMs: 60_000,
        label: "receipt photos",
      })
      const house = await prisma.room.findUnique({
        where: { code: data.code },
        select: { id: true, kind: true },
      })
      if (!house || parseRoomKind(house.kind) !== "HOUSEHOLD") {
        throw new Error("House not found")
      }
      const expense = await prisma.expense.findFirst({
        where: { id: data.expenseId, roomId: house.id },
        select: { receiptBytes: true, receiptMimeType: true },
      })
      if (!expense?.receiptBytes || expense.receiptBytes.length === 0) {
        return null
      }
      return {
        mimeType: expense.receiptMimeType ?? "image/jpeg",
        base64: encodePaymentProof(expense.receiptBytes),
      }
    }
  )
