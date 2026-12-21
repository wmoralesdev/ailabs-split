import { randomBytes } from "node:crypto"

import { normalizeEmail } from "@/lib/email-address"
import { emailAllowed } from "@/lib/email-notifications"
import { buildInviteEmail, sumByCurrency } from "@/lib/invite-email"
import type { InviteSummary } from "@/lib/invite-email"
import { prisma } from "@/lib/prisma"
import { parseRoomKind } from "@/lib/room-kind"
import {
  findUserIdByEmail,
  primaryEmailForUser,
  verifiedEmailsForUser,
} from "@/server/clerk-users.server"
import { appOrigin, emailConfigured, sendEmail } from "@/server/email.server"
import { loadEmailPrefs } from "@/server/notifications.server"

function contactKey(name: string, email?: string | null): string {
  return email ? normalizeEmail(email) : `name:${name.trim().toLowerCase()}`
}

/**
 * Save everyone the owner just added to a room as a contact. Name-only
 * entries dedupe by name; an email upgrades the name-only contact in place.
 */
export async function rememberContacts(
  ownerUserId: string,
  people: Array<{ name: string; email?: string | null }>
): Promise<void> {
  const now = new Date()
  for (const person of people) {
    const name = person.name.trim()
    if (!name) continue
    const email = person.email ? normalizeEmail(person.email) : null
    const nameKey = contactKey(name)
    try {
      if (email) {
        // The main email or any extra one on a contact.
        const byEmail = await prisma.contact.findFirst({
          where: {
            ownerUserId,
            OR: [{ key: email }, { emails: { has: email } }],
          },
        })
        if (byEmail) {
          await prisma.contact.update({
            where: { id: byEmail.id },
            data: { timesUsed: { increment: 1 }, lastUsedAt: now },
          })
          continue
        }
        const byName = await prisma.contact.findUnique({
          where: { ownerUserId_key: { ownerUserId, key: nameKey } },
        })
        if (byName) {
          await prisma.contact.update({
            where: { id: byName.id },
            data: {
              key: email,
              email,
              emails: [email],
              timesUsed: { increment: 1 },
              lastUsedAt: now,
            },
          })
          continue
        }
        await prisma.contact.create({
          data: { ownerUserId, name, key: email, email, emails: [email] },
        })
        continue
      }

      // Name only: bump an existing contact with that name (with or without email).
      const sameName = await prisma.contact.findFirst({
        where: { ownerUserId, name: { equals: name, mode: "insensitive" } },
        orderBy: [{ timesUsed: "desc" }, { lastUsedAt: "desc" }],
      })
      if (sameName) {
        await prisma.contact.update({
          where: { id: sameName.id },
          data: { timesUsed: { increment: 1 }, lastUsedAt: now },
        })
        continue
      }
      await prisma.contact.create({
        data: { ownerUserId, name, key: nameKey, email: null },
      })
    } catch (error) {
      // A unique race or a bad row must never fail the room write.
      console.error("[contacts] could not save contact", error)
    }
  }
}

/**
 * Save one person as a contact without counting it as a new room: they
 * joined a room the owner already added them to. Fills in their email when
 * the owner only had their name. Never throws.
 */
async function rememberJoinedContact(
  ownerUserId: string,
  person: { name: string; email: string | null }
): Promise<void> {
  const name = person.name.trim()
  if (!name) return
  const email = person.email ? normalizeEmail(person.email) : null
  const now = new Date()
  try {
    if (email) {
      const byEmail = await prisma.contact.findFirst({
        where: {
          ownerUserId,
          OR: [{ key: email }, { emails: { has: email } }],
        },
      })
      if (byEmail) return
      const byName = await prisma.contact.findFirst({
        where: {
          ownerUserId,
          email: null,
          name: { equals: name, mode: "insensitive" },
        },
      })
      if (byName) {
        await prisma.contact.update({
          where: { id: byName.id },
          data: { key: email, email, emails: [email], lastUsedAt: now },
        })
        return
      }
      await prisma.contact.create({
        data: { ownerUserId, name, key: email, email, emails: [email] },
      })
      return
    }
    const sameName = await prisma.contact.findFirst({
      where: { ownerUserId, name: { equals: name, mode: "insensitive" } },
    })
    if (sameName) return
    await prisma.contact.create({
      data: { ownerUserId, name, key: contactKey(name), email: null },
    })
  } catch (error) {
    console.error("[contacts] could not save joined contact", error)
  }
}

/**
 * Someone signed in just took a seat: save them in the contacts of whoever
 * created the room (and of whoever invited them, when that's someone else),
 * under the name the room knows them by. Never throws.
 */
export async function rememberJoiner(input: {
  memberId: string
  userId: string
  invitedByUserId?: string | null
}): Promise<void> {
  try {
    const member = await prisma.member.findUnique({
      where: { id: input.memberId },
      select: { name: true, room: { select: { ownerUserId: true } } },
    })
    if (!member) return
    const owners = [
      ...new Set([member.room.ownerUserId, input.invitedByUserId]),
    ].filter((id): id is string => Boolean(id) && id !== input.userId)
    if (owners.length === 0) return
    const email = await primaryEmailForUser(input.userId)
    for (const ownerUserId of owners) {
      await rememberJoinedContact(ownerUserId, { name: member.name, email })
    }
  } catch (error) {
    console.error("[contacts] could not remember joiner", error)
  }
}

/** Tie a seat to an account unless the account already sits elsewhere in the room. */
async function linkSeat(
  roomId: string,
  memberId: string,
  userId: string,
  invitedByUserId?: string | null
): Promise<boolean> {
  const taken = await prisma.member.count({ where: { roomId, userId } })
  if (taken > 0) return false
  const updated = await prisma.member.updateMany({
    where: { id: memberId, userId: null },
    data: { userId },
  })
  if (updated.count === 0) return false
  await rememberJoiner({ memberId, userId, invitedByUserId })
  return true
}

async function loadSummaryRoom(roomId: string) {
  return prisma.room.findUnique({
    where: { id: roomId },
    select: {
      id: true,
      code: true,
      name: true,
      kind: true,
      currency: true,
      members: { select: { id: true, name: true, userId: true } },
      expenses: {
        where: { isPersonal: false },
        orderBy: { createdAt: "desc" },
        select: {
          title: true,
          amountCents: true,
          currency: true,
          paidBy: { select: { name: true } },
          shares: { select: { memberId: true, amountCents: true } },
        },
      },
    },
  })
}

type SummaryRoom = NonNullable<Awaited<ReturnType<typeof loadSummaryRoom>>>

function buildSummary(
  room: SummaryRoom,
  inviterName: string,
  recipient: { id: string; name: string },
  url: string
): InviteSummary {
  const currencyOf = (currency: string | null) => currency ?? room.currency
  return {
    inviterName,
    recipientName: recipient.name,
    roomName: room.name,
    kind: parseRoomKind(room.kind),
    code: room.code,
    url,
    members: room.members.map((member) => member.name),
    expenseCount: room.expenses.length,
    totals: sumByCurrency(
      room.expenses.map((expense) => ({
        currency: currencyOf(expense.currency),
        cents: expense.amountCents,
      }))
    ),
    yourShare: sumByCurrency(
      room.expenses.flatMap((expense) =>
        expense.shares
          .filter((share) => share.memberId === recipient.id)
          .map((share) => ({
            currency: currencyOf(expense.currency),
            cents: share.amountCents,
          }))
      )
    ),
    recent: room.expenses.slice(0, 5).map((expense) => ({
      title: expense.title,
      amountCents: expense.amountCents,
      currency: currencyOf(expense.currency),
      paidBy: expense.paidBy.name,
    })),
  }
}

/** Emails one account may send per hour, counted in the database. */
const INVITES_PER_HOUR = 40

async function invitesLeft(userId: string): Promise<number> {
  const sent = await prisma.invite.count({
    where: {
      invitedByUserId: userId,
      createdAt: { gt: new Date(Date.now() - 60 * 60_000) },
    },
  })
  return Math.max(0, INVITES_PER_HOUR - sent)
}

export type InviteOutcome = {
  memberId: string
  status: "SENT" | "SKIPPED" | "FAILED" | "LINKED_ONLY" | "ALREADY_INVITED"
  linked: boolean
}

/**
 * Invite seats by email. For each seat: store the email, link it right away
 * when that email already has an account (so the room and its expenses show
 * up without accepting), and send one email. A seat already invited with the
 * same email is not emailed again.
 */
export async function inviteSeats(input: {
  roomId: string
  inviterUserId: string
  people: Array<{ memberId: string; email: string }>
}): Promise<InviteOutcome[]> {
  if (input.people.length === 0) return []
  const room = await loadSummaryRoom(input.roomId)
  if (!room) return []
  const inviter = room.members.find(
    (member) => member.userId === input.inviterUserId
  )
  const inviterName = inviter?.name ?? "Someone"
  const outcomes: InviteOutcome[] = []
  let budget = await invitesLeft(input.inviterUserId)

  for (const person of input.people) {
    const member = room.members.find((row) => row.id === person.memberId)
    if (!member) continue
    if (member.userId === input.inviterUserId) continue
    const email = normalizeEmail(person.email)

    const previous = await prisma.invite.findFirst({
      where: { memberId: member.id, email },
      orderBy: { createdAt: "desc" },
    })

    await prisma.member.update({
      where: { id: member.id },
      data: { email },
    })

    let linked = Boolean(member.userId)
    let accountId = member.userId
    if (!member.userId) {
      accountId = await findUserIdByEmail(email)
      if (accountId && accountId !== input.inviterUserId) {
        linked = await linkSeat(
          room.id,
          member.id,
          accountId,
          input.inviterUserId
        )
        if (linked) member.userId = accountId
      }
    }

    // One email per seat and address. Retry only when it never went out.
    if (
      previous &&
      (previous.status === "SENT" || previous.status === "ACCEPTED")
    ) {
      outcomes.push({ memberId: member.id, status: "ALREADY_INVITED", linked })
      continue
    }

    // An account that turned invites off still gets the seat, just no email.
    const optedOut =
      accountId !== null &&
      !emailAllowed(await loadEmailPrefs(accountId), "invites")
    if (!emailConfigured() || optedOut) {
      outcomes.push({ memberId: member.id, status: "LINKED_ONLY", linked })
      continue
    }
    if (budget <= 0) {
      outcomes.push({ memberId: member.id, status: "SKIPPED", linked })
      continue
    }
    budget -= 1

    const token = randomBytes(24).toString("base64url")
    const invite = await prisma.invite.create({
      data: {
        roomId: room.id,
        memberId: member.id,
        email,
        token,
        invitedByUserId: input.inviterUserId,
        status: linked ? "ACCEPTED" : "SENT",
        ...(linked ? { acceptedAt: new Date() } : {}),
      },
    })
    const url = `${appOrigin()}/r/${room.code}?invite=${encodeURIComponent(token)}`
    const message = buildInviteEmail(
      buildSummary(room, inviterName, member, url)
    )
    const result = await sendEmail({ to: email, ...message })
    switch (result.status) {
      case "SENT":
        if (result.messageId) {
          await prisma.invite.update({
            where: { id: invite.id },
            data: { sesMessageId: result.messageId },
          })
        }
        break
      case "SKIPPED":
      case "FAILED":
        await prisma.invite.update({
          where: { id: invite.id },
          data: {
            status: result.status,
            error: result.status === "FAILED" ? result.error : result.reason,
          },
        })
        break
      default: {
        const _never: never = result
        throw new Error(`Unknown send result: ${String(_never)}`)
      }
    }
    outcomes.push({ memberId: member.id, status: result.status, linked })
  }
  return outcomes
}

/**
 * Link every seat invited with one of this account's verified emails. Runs
 * on Home, so an invite works even if the email link is never opened.
 */
export async function linkPendingSeatsForUser(userId: string): Promise<number> {
  const pending = await prisma.member.count({
    where: { email: { not: null }, userId: null },
  })
  if (pending === 0) return 0
  const emails = await verifiedEmailsForUser(userId)
  if (emails.length === 0) return 0
  const seats = await prisma.member.findMany({
    where: { email: { in: emails }, userId: null },
    select: { id: true, roomId: true },
  })
  let count = 0
  for (const seat of seats) {
    if (!(await linkSeat(seat.roomId, seat.id, userId))) continue
    count += 1
    await prisma.invite.updateMany({
      where: { memberId: seat.id, status: { not: "ACCEPTED" } },
      data: { status: "ACCEPTED", acceptedAt: new Date() },
    })
  }
  return count
}

/**
 * Take the seat from an email link. Works with any account, since only the
 * invitee has the token. Returns the seat this account holds in the room.
 */
export async function acceptInviteToken(
  token: string,
  userId: string
): Promise<{ code: string; memberId: string }> {
  const invite = await prisma.invite.findUnique({
    where: { token },
    include: {
      room: { select: { id: true, code: true } },
      member: { select: { id: true, userId: true } },
    },
  })
  if (!invite) throw new Error("This invite link is not valid anymore")

  const mine = await prisma.member.findFirst({
    where: { roomId: invite.room.id, userId },
    select: { id: true },
  })
  if (mine) {
    if (mine.id === invite.member.id) await markAccepted(invite.id)
    return { code: invite.room.code, memberId: mine.id }
  }
  if (invite.member.userId && invite.member.userId !== userId) {
    throw new Error("Someone already took this spot")
  }
  if (
    !(await linkSeat(
      invite.room.id,
      invite.member.id,
      userId,
      invite.invitedByUserId
    ))
  ) {
    throw new Error("Someone already took this spot")
  }
  await markAccepted(invite.id)
  return { code: invite.room.code, memberId: invite.member.id }
}

async function markAccepted(inviteId: string): Promise<void> {
  await prisma.invite.update({
    where: { id: inviteId },
    data: { status: "ACCEPTED", acceptedAt: new Date() },
  })
}

/**
 * After people are added to a room by a signed-in person: save them all as
 * that person's contacts and invite the ones who came with an email.
 * Never throws; the room write already happened.
 */
export async function afterPeopleAdded(input: {
  roomId: string
  userId: string | null
  added: Array<{ id: string; name: string }>
  invites: Array<{ name: string; email: string }>
}): Promise<void> {
  if (!input.userId || input.added.length === 0) return
  const emailByName = new Map(
    input.invites.map((row) => [row.name.trim().toLowerCase(), row.email])
  )
  const people = input.added.map((member) => ({
    memberId: member.id,
    name: member.name,
    email: emailByName.get(member.name.trim().toLowerCase()),
  }))
  try {
    await rememberContacts(input.userId, people)
    await inviteSeats({
      roomId: input.roomId,
      inviterUserId: input.userId,
      people: people.flatMap((person) =>
        person.email ? [{ memberId: person.memberId, email: person.email }] : []
      ),
    })
  } catch (error) {
    console.error("[invites] after people added failed", error)
  }
}
