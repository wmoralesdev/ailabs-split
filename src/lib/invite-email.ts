import { renderEmail } from "@/lib/email-layout"
import { roomKindLabel, roomKindNoun } from "@/lib/room-kind"
import type { RoomKind } from "@/lib/room-kind"
import { formatMoney } from "@/lib/settle"

export type MoneyByCurrency = Array<{ currency: string; cents: number }>

/** Everything the invite shows about the room at the moment it is sent. */
export type InviteSummary = {
  inviterName: string
  recipientName: string
  roomName: string
  kind: RoomKind
  code: string
  url: string
  members: string[]
  expenseCount: number
  totals: MoneyByCurrency
  /** Sum of the recipient's shares; empty when nothing is on them yet. */
  yourShare: MoneyByCurrency
  recent: Array<{
    title: string
    amountCents: number
    currency: string
    paidBy: string
  }>
}

export { escapeHtml } from "@/lib/email-layout"

/** Group amounts by currency, biggest first. */
export function sumByCurrency(
  rows: Array<{ currency: string; cents: number }>
): MoneyByCurrency {
  const map = new Map<string, number>()
  for (const row of rows) {
    map.set(row.currency, (map.get(row.currency) ?? 0) + row.cents)
  }
  return [...map.entries()]
    .map(([currency, cents]) => ({ currency, cents }))
    .filter((row) => row.cents !== 0)
    .sort((a, b) => b.cents - a.cents)
}

function money(rows: MoneyByCurrency): string {
  return rows.map((row) => formatMoney(row.cents, row.currency)).join(" + ")
}

function joinNames(names: string[]): string {
  if (names.length <= 1) return names.join("")
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`
}

/** Plain lines shared by the text and HTML bodies. */
export function inviteSummaryLines(summary: InviteSummary): {
  headline: string
  people: string
  spent: string | null
  share: string | null
} {
  const noun = roomKindNoun(summary.kind)
  const others = summary.members.filter(
    (name) => name.toLowerCase() !== summary.recipientName.toLowerCase()
  )
  return {
    headline: `${summary.inviterName} added you to the ${noun} “${summary.roomName}”`,
    people: others.length
      ? `With ${joinNames(others)}.`
      : `Just you for now.`,
    spent:
      summary.expenseCount > 0
        ? `${summary.expenseCount} ${summary.expenseCount === 1 ? "expense" : "expenses"} so far · ${money(summary.totals)}`
        : null,
    share: summary.yourShare.length
      ? `Your part so far: ${money(summary.yourShare)}`
      : null,
  }
}

export function buildInviteEmail(summary: InviteSummary): {
  subject: string
  text: string
  html: string
} {
  const lines = inviteSummaryLines(summary)
  const noun = roomKindNoun(summary.kind)
  const others = summary.members.filter(
    (name) => name.toLowerCase() !== summary.recipientName.toLowerCase()
  )
  const share = summary.yourShare.length ? money(summary.yourShare) : null

  return renderEmail({
    subject: `${summary.inviterName} added you to “${summary.roomName}” on Split`,
    preheader: [lines.people, lines.spent].filter(Boolean).join(" "),
    origin: new URL(summary.url).origin,
    greetingName: summary.recipientName,
    intro: [
      `${summary.inviterName} added you to the ${noun} “${summary.roomName}” on Split.${
        share ? ` Your part so far is ${share}.` : ""
      }`,
      "Sign in with this email and it shows up on your Split home.",
    ],
    card: {
      title: roomKindLabel(summary.kind),
      status: { label: "You're in", tone: "purple" },
      figure: { kind: "text", value: summary.roomName },
      notes: [
        others.length
          ? `With ${joinNames(others)}`
          : "Just you for now",
        ...(lines.spent ? [lines.spent] : []),
      ],
      foot: share
        ? { label: "Your part so far", value: share }
        : { label: "Added by", value: summary.inviterName },
    },
    rowsTitle: "Latest expenses",
    rows: summary.recent.map((row) => ({
      label: row.title,
      detail: `Paid by ${row.paidBy}`,
      amount: formatMoney(row.amountCents, row.currency),
    })),
    cta: { label: `Open ${summary.roomName}`, url: summary.url },
    ctaNote: `Room code ${summary.code}`,
    footer: {
      text: `You got this because ${summary.inviterName} added you on Split with this address. Not you? Just ignore it.`,
    },
  })
}
