import { roomKindNoun } from "@/lib/room-kind"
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

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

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
  const subject = `${summary.inviterName} added you to “${summary.roomName}” on Split`

  const recentText = summary.recent.map(
    (row) =>
      `- ${row.title}: ${formatMoney(row.amountCents, row.currency)} (paid by ${row.paidBy})`
  )
  const text = [
    `Hi ${summary.recipientName},`,
    "",
    `${lines.headline}.`,
    lines.people,
    ...(lines.spent ? [lines.spent] : []),
    ...(lines.share ? [lines.share] : []),
    ...(recentText.length ? ["", "Latest:", ...recentText] : []),
    "",
    `Open it: ${summary.url}`,
    `Code: ${summary.code}`,
    "",
    "Sign in with this email and it shows up on your Split home.",
  ].join("\n")

  const e = escapeHtml
  const recentHtml = summary.recent.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:16px 0 0;border-top:1px solid #e7e5e4">
${summary.recent
  .map(
    (row) => `<tr>
<td style="padding:10px 0;border-bottom:1px solid #e7e5e4;font-size:15px;color:#1c1917">${e(row.title)}<br><span style="font-size:13px;color:#78716c">Paid by ${e(row.paidBy)}</span></td>
<td align="right" style="padding:10px 0;border-bottom:1px solid #e7e5e4;font-size:15px;color:#1c1917;white-space:nowrap">${e(formatMoney(row.amountCents, row.currency))}</td>
</tr>`
  )
  .join("\n")}
</table>`
    : ""

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(subject)}</title></head>
<body style="margin:0;padding:0;background:#f5f5f4;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border-radius:16px">
<tr><td style="padding:28px 24px">
<p style="margin:0 0 4px;font-size:13px;color:#78716c">Split</p>
<h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;color:#1c1917">${e(lines.headline)}</h1>
<p style="margin:0 0 6px;font-size:15px;color:#44403c">${e(lines.people)}</p>
${lines.spent ? `<p style="margin:0 0 6px;font-size:15px;color:#44403c">${e(lines.spent)}</p>` : ""}
${lines.share ? `<p style="margin:0 0 6px;font-size:15px;font-weight:600;color:#1c1917">${e(lines.share)}</p>` : ""}
${recentHtml}
<p style="margin:24px 0 8px"><a href="${e(summary.url)}" style="display:inline-block;background:#1c1917;color:#ffffff;text-decoration:none;font-size:15px;font-weight:600;padding:12px 20px;border-radius:999px">Open ${e(summary.roomName)}</a></p>
<p style="margin:0;font-size:13px;color:#78716c">Code ${e(summary.code)}. Sign in with this email and it shows up on your Split home.</p>
</td></tr></table>
</td></tr></table>
</body></html>`

  return { subject, text, html }
}
