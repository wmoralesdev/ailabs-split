/**
 * The one look every Split email shares: Ai Labs header, greeting, a dark
 * card with the number that matters, a button, a sign-off and a small footer.
 * Tables and inline styles only, so Gmail, Outlook and Apple Mail agree.
 */

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

export type EmailTone = "green" | "amber" | "purple" | "gray"

export type EmailCard = {
  /** Top left, bold. E.g. the room name. */
  title: string
  /** Muted after the title. E.g. "trip". */
  titleMuted?: string
  /** Top right pill with a colored dot. */
  status?: { label: string; tone: EmailTone }
  /** The big thing: an amount ("$164.51") or a name. */
  figure: { kind: "amount" | "text"; value: string }
  /** Short lines beside (amount) or under (text) the figure. */
  notes?: string[]
  /** Bottom block, e.g. "From" / "Hector". */
  foot?: { label: string; value: string }
}

export type EmailRow = { label: string; detail?: string; amount: string }

export type EmailLayoutInput = {
  subject: string
  /** Inbox preview text. */
  preheader: string
  /** Absolute origin for images, e.g. https://split.ailabs.sv */
  origin: string
  greetingName?: string | null
  /** Paragraphs above the card. */
  intro: string[]
  card?: EmailCard
  rowsTitle?: string
  rows?: EmailRow[]
  cta: { label: string; url: string }
  /** Small line under the button, e.g. the room code. */
  ctaNote?: string
  links?: Array<{ label: string; url: string }>
  /** Grey footer text, plus an optional link at the end. */
  footer: { text: string; link?: { label: string; url: string } }
}

const INK = "#16131f"
const BODY = "#2b2834"
const MUTED = "#6b6778"
const LINE = "#e6e4ec"
const CARD = "#0f0d15"
const CARD_MUTED = "#9e9aac"
const CARD_LINE = "#34303f"
const FONT =
  "-apple-system,BlinkMacSystemFont,'Inter','Segoe UI',Roboto,Helvetica,Arial,sans-serif"

const DOT: Record<EmailTone, string> = {
  green: "#34d399",
  amber: "#f5a524",
  purple: "#9d8cff",
  gray: "#9e9aac",
}

function greeting(name: string | null | undefined): string {
  const first = name?.trim().split(/\s+/)[0]
  return first ? `Hi ${first},` : "Hi,"
}

/** "$1,284.50" → big "$1,284" + small ".50". Anything else stays whole. */
function amountHtml(value: string): string {
  const e = escapeHtml
  const match = /^(.*\d)([.,]\d{2})(\s*[A-Z]{3})?$/.exec(value)
  if (!match) return e(value)
  return `${e(match[1])}<span style="font-size:30px;letter-spacing:-1px;color:${CARD_MUTED}">${e(match[2])}${match[3] ? e(match[3]) : ""}</span>`
}

function cardHtml(card: EmailCard): string {
  const e = escapeHtml
  const notes = card.notes ?? []
  const status = card.status
    ? `<td align="right" valign="top" style="font-size:14px;line-height:20px;color:#ffffff;white-space:nowrap"><span style="display:inline-block;width:8px;height:8px;border-radius:4px;background:${DOT[card.status.tone]};margin-right:8px;vertical-align:1px"></span>${e(card.status.label)}</td>`
    : ""
  const header = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td valign="top" style="font-size:15px;line-height:20px;font-weight:600;color:#ffffff">${e(card.title)}${card.titleMuted ? ` <span style="font-weight:500;color:${CARD_MUTED}">${e(card.titleMuted)}</span>` : ""}</td>
${status}
</tr></table>`

  const notesHtml = notes
    .map(
      (line, i) =>
        `<div style="font-size:15px;line-height:22px;color:${i === 0 ? "#ffffff" : CARD_MUTED}">${e(line)}</div>`
    )
    .join("")

  const figure =
    card.figure.kind === "amount"
      ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0 0"><tr>
<td class="sp-stack sp-amount" valign="middle" style="font-size:60px;line-height:64px;font-weight:700;letter-spacing:-3px;color:#ffffff;white-space:nowrap;padding:0 20px 0 0">${amountHtml(card.figure.value)}</td>
${notes.length ? `<td class="sp-stack sp-notes" valign="middle" style="padding:4px 0 0">${notesHtml}</td>` : ""}
</tr></table>`
      : `<div class="sp-name" style="margin:22px 0 0;font-size:40px;line-height:44px;font-weight:700;letter-spacing:-1.5px;color:#ffffff">${e(card.figure.value)}</div>
${notes.length ? `<div style="margin:10px 0 0">${notesHtml}</div>` : ""}`

  const foot = card.foot
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:24px 0 0;border-top:1px dashed ${CARD_LINE}"><tr>
<td style="padding:18px 0 0"><div style="font-size:13px;line-height:18px;color:${CARD_MUTED}">${e(card.foot.label)}</div>
<div class="sp-foot" style="margin:2px 0 0;font-size:24px;line-height:30px;font-weight:700;letter-spacing:-0.5px;color:#ffffff">${e(card.foot.value)}</div></td>
</tr></table>`
    : ""

  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:24px 0 0;background:${CARD};border-radius:18px"><tr><td class="sp-card" style="padding:24px 24px 22px">
${header}
${figure}
${foot}
</td></tr></table>`
}

function rowsHtml(title: string | undefined, rows: EmailRow[]): string {
  if (rows.length === 0) return ""
  const e = escapeHtml
  return `${title ? `<p style="margin:28px 0 0;font-size:13px;line-height:18px;font-weight:600;letter-spacing:0.4px;text-transform:uppercase;color:${MUTED}">${e(title)}</p>` : ""}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:${title ? "8px" : "24px"} 0 0;border-top:1px solid ${LINE}">
${rows
  .map(
    (row) => `<tr>
<td style="padding:12px 0;border-bottom:1px solid ${LINE};font-size:16px;line-height:22px;color:${INK}">${e(row.label)}${row.detail ? `<br><span style="font-size:14px;color:${MUTED}">${e(row.detail)}</span>` : ""}</td>
<td align="right" valign="top" style="padding:12px 0;border-bottom:1px solid ${LINE};font-size:16px;line-height:22px;font-weight:600;color:${INK};white-space:nowrap">${e(row.amount)}</td>
</tr>`
  )
  .join("\n")}
</table>`
}

export function renderEmailHtml(input: EmailLayoutInput): string {
  const e = escapeHtml
  const p = (text: string) =>
    `<p class="sp-text" style="margin:0 0 16px;font-size:17px;line-height:27px;color:${BODY}">${e(text)}</p>`
  const links = input.links ?? []

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light"><title>${e(input.subject)}</title>
<style>
@media (max-width:520px){
  .sp-wrap{padding:24px 16px 32px !important}
  .sp-card{padding:20px 18px 18px !important}
  .sp-stack{display:block !important;padding:0 !important}
  .sp-notes{padding:8px 0 0 !important}
  .sp-amount{font-size:52px !important;line-height:56px !important}
  .sp-name{font-size:32px !important;line-height:36px !important}
  .sp-foot{font-size:22px !important;line-height:28px !important}
  .sp-text{font-size:16px !important;line-height:25px !important}
}
</style></head>
<body style="margin:0;padding:0;background:#ffffff;font-family:${FONT};-webkit-font-smoothing:antialiased">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${e(input.preheader)}&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px"><tr><td class="sp-wrap" style="padding:32px 20px 40px;font-family:${FONT}">

<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 28px"><tr>
<td valign="middle" style="padding:0 8px 0 0"><img src="${e(input.origin)}/brand/email/ailabs-iso-dark.png" width="21" height="24" alt="" style="display:block;border:0"></td>
<td valign="middle" style="font-size:22px;line-height:24px;font-weight:700;letter-spacing:-0.5px;color:${INK}">Split</td>
</tr></table>

${p(greeting(input.greetingName))}
${input.intro.map(p).join("\n")}
${input.card ? cardHtml(input.card) : ""}
${rowsHtml(input.rowsTitle, input.rows ?? [])}

<table role="presentation" cellpadding="0" cellspacing="0" style="margin:32px 0 0"><tr><td style="background:${INK};border-radius:12px"><a href="${e(input.cta.url)}" style="display:inline-block;padding:15px 26px;font-size:17px;line-height:20px;font-weight:600;color:#ffffff;text-decoration:none">${e(input.cta.label)}</a></td></tr></table>
${input.ctaNote ? `<p style="margin:12px 0 0;font-size:14px;line-height:20px;color:${MUTED}">${e(input.ctaNote)}</p>` : ""}
${
  links.length
    ? `<p style="margin:22px 0 0;font-size:16px;line-height:24px;color:${MUTED}">${links
        .map(
          (link) =>
            `<a href="${e(link.url)}" style="color:${INK};text-decoration:underline">${e(link.label)}</a>`
        )
        .join(`&nbsp; · &nbsp;`)}</p>`
    : ""
}

<p class="sp-text" style="margin:36px 0 0;font-size:17px;line-height:27px;color:${BODY}">See you around,<br>Split</p>

<p style="margin:44px 0 0;font-size:13px;line-height:20px;color:#8f8b9c">${e(input.footer.text)}${
    input.footer.link
      ? ` <a href="${e(input.footer.link.url)}" style="color:#8f8b9c;text-decoration:underline">${e(input.footer.link.label)}</a>`
      : ""
  }</p>

</td></tr></table>
</td></tr></table>
</body></html>`
}

/** Plain-text twin of the same content. */
export function renderEmailText(input: EmailLayoutInput): string {
  const card = input.card
  const rows = input.rows ?? []
  return [
    greeting(input.greetingName),
    "",
    ...input.intro.flatMap((line) => [line, ""]),
    ...(card
      ? [
          `${card.title}${card.titleMuted ? ` (${card.titleMuted})` : ""}${card.status ? ` · ${card.status.label}` : ""}`,
          card.figure.value,
          ...(card.notes ?? []),
          ...(card.foot ? [`${card.foot.label}: ${card.foot.value}`] : []),
          "",
        ]
      : []),
    ...(rows.length
      ? [
          ...(input.rowsTitle ? [input.rowsTitle] : []),
          ...rows.map(
            (row) =>
              `- ${row.label}${row.detail ? ` (${row.detail})` : ""}: ${row.amount}`
          ),
          "",
        ]
      : []),
    `${input.cta.label}: ${input.cta.url}`,
    ...(input.ctaNote ? [input.ctaNote] : []),
    ...input.links?.map((link) => `${link.label}: ${link.url}`) ?? [],
    "",
    "See you around,",
    "Split",
    "",
    `${input.footer.text}${input.footer.link ? ` ${input.footer.link.label}: ${input.footer.link.url}` : ""}`,
  ].join("\n")
}

export function renderEmail(input: EmailLayoutInput): {
  subject: string
  text: string
  html: string
} {
  return {
    subject: input.subject,
    text: renderEmailText(input),
    html: renderEmailHtml(input),
  }
}
