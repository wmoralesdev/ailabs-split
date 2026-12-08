import {
  EMAIL_NOTIFICATIONS,
  emailAllowed,
  resolveEmailPrefs,
} from "@/lib/email-notifications"
import type { EmailNotificationId, EmailPrefs } from "@/lib/email-notifications"
import { buildNotificationEmail } from "@/lib/notification-email"
import type { NotificationEmailInput } from "@/lib/notification-email"
import { prisma } from "@/lib/prisma"
import { parseRoomKind, roomKindLabel, roomKindNoun } from "@/lib/room-kind"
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

type Draft = Omit<NotificationEmailInput, "settingsUrl" | "reason" | "origin">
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
  const origin = appOrigin()
  const settingsUrl = `${origin}/settings`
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
          origin,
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
        shares: {
          include: { member: { select: { name: true, userId: true } } },
        },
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
      const part = formatMoney(share.amountCents, currency)
      outgoing.push({
        userId,
        draft: {
          subject: `${expense.title}: ${total} in “${expense.room.name}”`,
          preheader: `Your part is ${part}. ${total} ${noun}, paid by ${paidByYou ? "you" : expense.paidBy.name}.`,
          greetingName: share.member.name,
          intro: [
            `${who} added “${expense.title}” to ${expense.room.name}. It was ${total} and ${paidByYou ? "you paid it" : `${expense.paidBy.name} paid it`}.`,
          ],
          card: {
            title: expense.room.name,
            titleMuted: roomKindNoun(kind),
            status: paidByYou
              ? { label: "You paid", tone: "green" }
              : {
                  label: kind === "HOUSEHOLD" ? "New charge" : "New expense",
                  tone: "purple",
                },
            figure: { kind: "amount", value: part },
            notes: ["Your part", `of ${total} · ${expense.title}`],
            foot: {
              label: "Paid by",
              value: paidByYou ? "You" : expense.paidBy.name,
            },
          },
          cta: {
            label: `Open ${expense.room.name}`,
            url: roomUrl(expense.room.code),
          },
          links: [
            {
              label: "See balances",
              url: roomUrl(expense.room.code, "/settle"),
            },
          ],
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
        shares: {
          include: {
            member: { select: { id: true, name: true, userId: true } },
          },
        },
      },
    })
    if (!expense) return
    const currency = expense.currency ?? expense.room.currency
    const who = actorName(expense.room.members, input.actorUserId)
    const total = formatMoney(expense.amountCents, currency)
    const payer = expense.paidBy.name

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
          preheader: `${who} closed the bill. Pay ${payer} ${part}.`,
          greetingName: share.member.name,
          intro: [
            `${who} closed the bill for ${expense.room.name}. The total was ${total} and ${payer} paid it, so your part goes to ${payer}.`,
          ],
          card: {
            title: expense.room.name,
            titleMuted: "bill",
            status: { label: "To pay", tone: "amber" },
            figure: { kind: "amount", value: part },
            notes: ["Your part", `of ${total} total`],
            foot: { label: "Pay", value: payer },
          },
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
            kind: true,
            members: { select: { name: true, userId: true } },
          },
        },
        fromMember: { select: { name: true, userId: true } },
        toMember: { select: { name: true, userId: true } },
      },
    })

    type Line = {
      who: string
      self: string
      direction: "in" | "out"
      other: string
      cents: number
      currency: string
      amount: string
      roomName: string
      roomNoun: string
      code: string
    }
    const byUser = new Map<string, Line[]>()
    for (const row of settlements) {
      const who = actorName(row.room.members, input.actorUserId)
      const amount = formatMoney(row.amountCents, row.currency)
      const sides = [
        {
          userId: row.toMember.userId,
          self: row.toMember.name,
          direction: "in" as const,
          other: row.fromMember.name,
        },
        {
          userId: row.fromMember.userId,
          self: row.fromMember.name,
          direction: "out" as const,
          other: row.toMember.name,
        },
      ]
      for (const side of sides) {
        if (!side.userId || side.userId === input.actorUserId) continue
        const list = byUser.get(side.userId) ?? []
        list.push({
          who,
          self: side.self,
          direction: side.direction,
          other: side.other,
          cents: row.amountCents,
          currency: row.currency,
          amount,
          roomName: row.room.name,
          roomNoun: roomKindNoun(parseRoomKind(row.room.kind)),
          code: row.room.code,
        })
        byUser.set(side.userId, list)
      }
    }

    const outgoing: Outgoing[] = []
    for (const [userId, lines] of byUser) {
      const first = lines[0]
      const balances = {
        label: "See balances",
        url: roomUrl(first.code, "/settle"),
      }
      const openRoom = { label: `Open ${first.roomName}`, url: roomUrl(first.code) }

      if (lines.length === 1 && first.direction === "in") {
        const byThird = first.who !== first.other
        outgoing.push({
          userId,
          draft: {
            subject: `${first.other} paid you ${first.amount}`,
            preheader: `In ${first.roomName}. It's already counted in your balances.`,
            greetingName: first.self,
            intro: [
              `${first.other} paid you ${first.amount} in ${first.roomName}.${byThird ? ` ${first.who} recorded it.` : ""} It's already counted in your balances.`,
            ],
            card: {
              title: first.roomName,
              titleMuted: first.roomNoun,
              status: { label: "Received", tone: "green" },
              figure: { kind: "amount", value: first.amount },
              notes: [
                "Paid to you",
                ...(byThird ? [`Recorded by ${first.who}`] : []),
              ],
              foot: { label: "From", value: first.other },
            },
            cta: balances,
            links: [openRoom],
          },
        })
        continue
      }

      if (lines.length === 1) {
        const byOther = first.who === first.other
        const subject = byOther
          ? `${first.other} marked your ${first.amount} as received`
          : `${first.who} recorded your ${first.amount} to ${first.other}`
        outgoing.push({
          userId,
          draft: {
            subject,
            preheader: `In ${first.roomName}. It's already counted in your balances.`,
            greetingName: first.self,
            intro: [
              byOther
                ? `${first.other} marked your ${first.amount} payment as received in ${first.roomName}.`
                : `${first.who} recorded your ${first.amount} payment to ${first.other} in ${first.roomName}.`,
              "If that doesn't look right, check the balances.",
            ],
            card: {
              title: first.roomName,
              titleMuted: first.roomNoun,
              status: { label: "Paid", tone: "green" },
              figure: { kind: "amount", value: first.amount },
              notes: ["Your payment", `Recorded by ${first.who}`],
              foot: { label: "To", value: first.other },
            },
            cta: balances,
            links: [openRoom],
          },
        })
        continue
      }

      const rooms = new Set(lines.map((line) => line.code))
      const currencies = new Set(lines.map((line) => line.currency))
      const net = lines.reduce(
        (sum, line) => sum + (line.direction === "in" ? line.cents : -line.cents),
        0
      )
      const count = `${lines.length} payments`
      const oneRoom = rooms.size === 1
      outgoing.push({
        userId,
        draft: {
          subject: `${first.who} recorded ${lines.length} payments with you`,
          preheader: oneRoom
            ? `${first.who} settled up in ${first.roomName}.`
            : `Across ${rooms.size} rooms.`,
          greetingName: first.self,
          intro: [
            oneRoom
              ? `${first.who} settled up in ${first.roomName}. These payments with you are now recorded.`
              : `${first.who} recorded ${count} with you across ${rooms.size} rooms.`,
          ],
          card: {
            title: oneRoom ? first.roomName : "Split",
            titleMuted: oneRoom ? first.roomNoun : `${rooms.size} rooms`,
            status: { label: "Settled", tone: "green" },
            ...(currencies.size === 1
              ? {
                  figure: {
                    kind: "amount" as const,
                    value: formatMoney(Math.abs(net), first.currency),
                  },
                  notes: [
                    net > 0 ? "Net to you" : net < 0 ? "Net from you" : "All even",
                    count,
                  ],
                }
              : { figure: { kind: "text" as const, value: count } }),
            foot: { label: "Recorded by", value: first.who },
          },
          rowsTitle: "Payments",
          rows: lines.map((line) => ({
            label:
              line.direction === "in"
                ? `${line.other} paid you`
                : `You paid ${line.other}`,
            detail: oneRoom ? undefined : line.roomName,
            amount: line.amount,
          })),
          cta: oneRoom ? balances : { label: "Open Split", url: appOrigin() },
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
    const kind = parseRoomKind(room.kind)
    const noun = roomKindNoun(kind)
    const manage = `You can now manage people, recurring bills and settings for this ${noun}.`
    await sendToAccounts("houseOwner", [
      {
        userId: input.toUserId,
        draft: {
          subject: `You now own “${room.name}” on Split`,
          preheader: manage,
          greetingName: room.members.find(
            (member) => member.userId === input.toUserId
          )?.name,
          intro: [`${who} made you the owner of ${room.name}.`, manage],
          card: {
            title: roomKindLabel(kind),
            status: { label: "Owner", tone: "purple" },
            figure: { kind: "text", value: room.name },
            notes: [
              `${room.members.length} ${room.members.length === 1 ? "person" : "people"}`,
            ],
            foot: { label: "Handed over by", value: who },
          },
          cta: { label: `Open ${room.name}`, url: roomUrl(room.code) },
        },
      },
    ])
  } catch (error) {
    console.error("[notify] house owner failed", error)
  }
}
