import {
  EMAIL_NOTIFICATIONS,
  emailAllowed,
  resolveEmailPrefs,
} from "@/lib/email-notifications"
import type { EmailNotificationId, EmailPrefs } from "@/lib/email-notifications"
import { buildNotificationEmail } from "@/lib/notification-email"
import type { NotificationEmailInput } from "@/lib/notification-email"
import { prisma } from "@/lib/prisma"
import { parseRoomKind, roomKindNoun } from "@/lib/room-kind"
import { formatMoney } from "@/lib/settle"
import { primaryEmailForUser } from "@/server/clerk-users.server"
import { appOrigin, emailConfigured, sendEmail } from "@/server/email.server"

/** An account's email choices; catalog defaults when it never saved any. */
export async function loadEmailPrefs(userId: string): Promise<EmailPrefs> {
  try {
    const row = await prisma.emailPreference.findUnique({ where: { userId } })
    return resolveEmailPrefs(row)
  } catch (error) {
    // Never let a prefs read fail an invite or a room write.
    console.error("[notify] could not read email prefs", error)
    return resolveEmailPrefs(null)
  }
}

type Draft = Omit<NotificationEmailInput, "settingsUrl" | "reason">
type Outgoing = { userId: string; draft: Draft }

/** Notification emails one account may get per hour (in-memory, per isolate). */
const PER_RECIPIENT_PER_HOUR = 30
const recipientWindows = new Map<string, { count: number; resetAt: number }>()

function underRecipientCap(userId: string): boolean {
  const now = Date.now()
  const window = recipientWindows.get(userId)
  if (!window || now >= window.resetAt) {
    recipientWindows.set(userId, { count: 1, resetAt: now + 60 * 60_000 })
    if (recipientWindows.size > 500) {
      for (const [key, entry] of recipientWindows) {
        if (now >= entry.resetAt) recipientWindows.delete(key)
      }
    }
    return true
  }
  if (window.count >= PER_RECIPIENT_PER_HOUR) return false
  window.count += 1
  return true
}

async function prefsFor(userIds: string[]): Promise<Map<string, EmailPrefs>> {
  const map = new Map<string, EmailPrefs>()
  try {
    const rows = await prisma.emailPreference.findMany({
      where: { userId: { in: userIds } },
    })
    for (const row of rows) map.set(row.userId, resolveEmailPrefs(row))
  } catch (error) {
    console.error("[notify] could not read email prefs", error)
  }
  return map
}

/** Local runs map dev ids to prod rows, so Clerk can't find them: use a fake address. */
async function addressFor(userId: string): Promise<string | null> {
  const address = await primaryEmailForUser(userId)
  if (address) return address
  return process.env.EMAIL_FIXTURE === "1" ? `${userId}@fixture.local` : null
}

/**
 * Email each account that wants this kind of email, in parallel. Never
 * throws: the write that triggered it already happened.
 */
async function sendToAccounts(
  id: EmailNotificationId,
  outgoing: Outgoing[]
): Promise<void> {
  if (outgoing.length === 0 || !emailConfigured()) return
  const prefs = await prefsFor(outgoing.map((item) => item.userId))
  const label = EMAIL_NOTIFICATIONS.find((entry) => entry.id === id)?.label
  const settingsUrl = `${appOrigin()}/settings`
  await Promise.all(
    outgoing.map(async ({ userId, draft }) => {
      try {
        const mine = prefs.get(userId) ?? resolveEmailPrefs(null)
        if (!emailAllowed(mine, id)) return
        if (!underRecipientCap(userId)) return
        const to = await addressFor(userId)
        if (!to) return
        const message = buildNotificationEmail({
          ...draft,
          settingsUrl,
          reason: `You get this because “${label ?? id}” is on in your Split emails.`,
        })
        await sendEmail({ to, ...message })
      } catch (error) {
        console.error(`[notify] ${id} to ${userId} failed`, error)
      }
    })
  )
}

function roomUrl(code: string, path = ""): string {
  return `${appOrigin()}/r/${code}${path}`
}

function actorName(
  members: Array<{ name: string; userId: string | null }>,
  actorUserId: string | null
): string {
  if (!actorUserId) return "Someone"
  return (
    members.find((member) => member.userId === actorUserId)?.name ?? "Someone"
  )
}

/** Trip expense or house charge: everyone signed in with a part on it. */
export async function notifyNewExpense(input: {
  expenseId: string
  actorUserId: string | null
}): Promise<void> {
  try {
    const expense = await prisma.expense.findUnique({
      where: { id: input.expenseId },
      include: {
        room: {
          select: {
            code: true,
            name: true,
            kind: true,
            currency: true,
            members: { select: { name: true, userId: true } },
          },
        },
        paidBy: { select: { name: true, userId: true } },
        shares: { include: { member: { select: { userId: true } } } },
      },
    })
    if (!expense || expense.isPersonal) return
    const kind = parseRoomKind(expense.room.kind)
    if (kind === "DINNER") return
    const currency = expense.currency ?? expense.room.currency
    const who = actorName(expense.room.members, input.actorUserId)
    const noun = kind === "HOUSEHOLD" ? "charge" : "expense"
    const total = formatMoney(expense.amountCents, currency)

    const outgoing: Outgoing[] = []
    for (const share of expense.shares) {
      const userId = share.member.userId
      if (!userId || userId === input.actorUserId || share.amountCents <= 0) {
        continue
      }
      const paidByYou = expense.paidBy.userId === userId
      outgoing.push({
        userId,
        draft: {
          subject: `${expense.title}: ${total} in “${expense.room.name}”`,
          heading: `${who} added “${expense.title}” to ${expense.room.name}`,
          lines: [
            `${total} ${noun}, paid by ${paidByYou ? "you" : expense.paidBy.name}.`,
          ],
          emphasis: `Your part: ${formatMoney(share.amountCents, currency)}`,
          cta: {
            label: `Open ${expense.room.name}`,
            url: roomUrl(expense.room.code),
          },
        },
      })
    }
    await sendToAccounts("newExpenses", outgoing)
  } catch (error) {
    console.error("[notify] new expense failed", error)
  }
}

/** A bill was confirmed: everyone with a part, except the person who paid it. */
export async function notifyBillReady(input: {
  expenseId: string
  actorUserId: string | null
}): Promise<void> {
  try {
    const expense = await prisma.expense.findUnique({
      where: { id: input.expenseId },
      include: {
        room: {
          select: {
            code: true,
            name: true,
            currency: true,
            members: { select: { name: true, userId: true } },
          },
        },
        paidBy: { select: { id: true, name: true } },
        shares: { include: { member: { select: { id: true, userId: true } } } },
      },
    })
    if (!expense) return
    const currency = expense.currency ?? expense.room.currency
    const who = actorName(expense.room.members, input.actorUserId)

    const outgoing: Outgoing[] = []
    for (const share of expense.shares) {
      const userId = share.member.userId
      if (!userId || userId === input.actorUserId) continue
      if (share.member.id === expense.paidBy.id || share.amountCents <= 0) {
        continue
      }
      const part = formatMoney(share.amountCents, currency)
      outgoing.push({
        userId,
        draft: {
          subject: `Your part of “${expense.room.name}” is ${part}`,
          heading: `${who} closed the bill for ${expense.room.name}`,
          lines: [
            `Total ${formatMoney(expense.amountCents, currency)}. ${expense.paidBy.name} paid it.`,
          ],
          emphasis: `Your part: ${part}. Pay ${expense.paidBy.name}.`,
          cta: { label: "See the bill", url: roomUrl(expense.room.code) },
        },
      })
    }
    await sendToAccounts("billReady", outgoing)
  } catch (error) {
    console.error("[notify] bill ready failed", error)
  }
}

/**
 * Payments just recorded (one, or a settle-all batch): one email per person
 * on either side, never to whoever recorded them.
 */
export async function notifyPayments(input: {
  settlementIds: string[]
  actorUserId: string | null
}): Promise<void> {
  if (input.settlementIds.length === 0) return
  try {
    const settlements = await prisma.settlement.findMany({
      where: { id: { in: input.settlementIds } },
      include: {
        room: {
          select: {
            code: true,
            name: true,
            members: { select: { name: true, userId: true } },
          },
        },
        fromMember: { select: { name: true, userId: true } },
        toMember: { select: { name: true, userId: true } },
      },
    })

    type Line = {
      who: string
      direction: "in" | "out"
      other: string
      amount: string
      roomName: string
      code: string
    }
    const byUser = new Map<string, Line[]>()
    for (const row of settlements) {
      const who = actorName(row.room.members, input.actorUserId)
      const amount = formatMoney(row.amountCents, row.currency)
      const sides = [
        {
          userId: row.toMember.userId,
          direction: "in" as const,
          other: row.fromMember.name,
        },
        {
          userId: row.fromMember.userId,
          direction: "out" as const,
          other: row.toMember.name,
        },
      ]
      for (const side of sides) {
        if (!side.userId || side.userId === input.actorUserId) continue
        const list = byUser.get(side.userId) ?? []
        list.push({
          who,
          direction: side.direction,
          other: side.other,
          amount,
          roomName: row.room.name,
          code: row.room.code,
        })
        byUser.set(side.userId, list)
      }
    }

    const outgoing: Outgoing[] = []
    for (const [userId, lines] of byUser) {
      const first = lines[0]
      if (lines.length === 1) {
        const subject =
          first.direction === "in"
            ? `${first.other} paid you ${first.amount}`
            : `${first.who} recorded your ${first.amount} to ${first.other}`
        outgoing.push({
          userId,
          draft: {
            subject,
            heading: subject,
            lines: [`In ${first.roomName}.`],
            cta: { label: "See balances", url: roomUrl(first.code, "/settle") },
          },
        })
        continue
      }
      const rooms = new Set(lines.map((line) => line.code))
      outgoing.push({
        userId,
        draft: {
          subject: `${first.who} recorded ${lines.length} payments with you`,
          heading: `${first.who} recorded ${lines.length} payments with you`,
          lines: [],
          rows: lines.map((line) => ({
            label:
              line.direction === "in"
                ? `${line.other} paid you`
                : `You paid ${line.other}`,
            detail: line.roomName,
            amount: line.amount,
          })),
          cta:
            rooms.size === 1
              ? { label: "See balances", url: roomUrl(first.code, "/settle") }
              : { label: "Open Split", url: appOrigin() },
        },
      })
    }
    await sendToAccounts("payments", outgoing)
  } catch (error) {
    console.error("[notify] payments failed", error)
  }
}

/** A house was handed over to someone else. */
export async function notifyHouseOwner(input: {
  roomId: string
  toUserId: string
  actorUserId: string | null
}): Promise<void> {
  if (input.toUserId === input.actorUserId) return
  try {
    const room = await prisma.room.findUnique({
      where: { id: input.roomId },
      select: {
        code: true,
        name: true,
        kind: true,
        members: { select: { name: true, userId: true } },
      },
    })
    if (!room) return
    const who = actorName(room.members, input.actorUserId)
    const noun = roomKindNoun(parseRoomKind(room.kind))
    await sendToAccounts("houseOwner", [
      {
        userId: input.toUserId,
        draft: {
          subject: `You now own “${room.name}” on Split`,
          heading: `${who} made you the owner of ${room.name}`,
          lines: [
            `You can now manage people, recurring bills and settings for this ${noun}.`,
          ],
          cta: { label: `Open ${room.name}`, url: roomUrl(room.code) },
        },
      },
    ])
  } catch (error) {
    console.error("[notify] house owner failed", error)
  }
}
