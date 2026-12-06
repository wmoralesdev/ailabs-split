import { escapeHtml } from "@/lib/invite-email"

export type NotificationEmailInput = {
  subject: string
  heading: string
  /** Short paragraphs under the heading. */
  lines: string[]
  /** Label/amount rows, e.g. each payment in a batch. */
  rows?: Array<{ label: string; detail?: string; amount: string }>
  /** The one line that matters most, shown bold (e.g. "Your part: $12.00"). */
  emphasis?: string
  cta: { label: string; url: string }
  /** Absolute link to the email settings pane. */
  settingsUrl: string
  /** Why this email arrived, e.g. "You get this because Payments is on." */
  reason: string
}

/** Same look as the invite email, plus a footer that links to the settings. */
export function buildNotificationEmail(input: NotificationEmailInput): {
  subject: string
  text: string
  html: string
} {
  const rows = input.rows ?? []
  const text = [
    input.heading,
    "",
    ...input.lines,
    ...(input.emphasis ? ["", input.emphasis] : []),
    ...(rows.length
      ? [
          "",
          ...rows.map(
            (row) =>
              `- ${row.label}${row.detail ? ` (${row.detail})` : ""}: ${row.amount}`
          ),
        ]
      : []),
    "",
    `${input.cta.label}: ${input.cta.url}`,
    "",
    `${input.reason} Change your emails: ${input.settingsUrl}`,
  ].join("\n")

  const e = escapeHtml
  const rowsHtml = rows.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:16px 0 0;border-top:1px solid #e7e5e4">
${rows
  .map(
    (row) => `<tr>
<td style="padding:10px 0;border-bottom:1px solid #e7e5e4;font-size:15px;color:#1c1917">${e(row.label)}${row.detail ? `<br><span style="font-size:13px;color:#78716c">${e(row.detail)}</span>` : ""}</td>
<td align="right" style="padding:10px 0;border-bottom:1px solid #e7e5e4;font-size:15px;color:#1c1917;white-space:nowrap">${e(row.amount)}</td>
</tr>`
  )
  .join("\n")}
</table>`
    : ""

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(input.subject)}</title></head>
<body style="margin:0;padding:0;background:#f5f5f4;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border-radius:16px">
<tr><td style="padding:28px 24px">
<p style="margin:0 0 4px;font-size:13px;color:#78716c">Split</p>
<h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;color:#1c1917">${e(input.heading)}</h1>
${input.lines.map((line) => `<p style="margin:0 0 6px;font-size:15px;color:#44403c">${e(line)}</p>`).join("\n")}
${input.emphasis ? `<p style="margin:0 0 6px;font-size:15px;font-weight:600;color:#1c1917">${e(input.emphasis)}</p>` : ""}
${rowsHtml}
<p style="margin:24px 0 0"><a href="${e(input.cta.url)}" style="display:inline-block;background:#1c1917;color:#ffffff;text-decoration:none;font-size:15px;font-weight:600;padding:12px 20px;border-radius:999px">${e(input.cta.label)}</a></p>
</td></tr></table>
<p style="max-width:480px;margin:16px auto 0;font-size:12px;line-height:1.5;color:#78716c">${e(input.reason)} <a href="${e(input.settingsUrl)}" style="color:#78716c">Change your emails</a></p>
</td></tr></table>
</body></html>`

  return { subject: input.subject, text, html }
}
