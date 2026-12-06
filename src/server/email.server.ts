import { SESv2Client, SendEmailCommand } from "@aws-sdk/client-sesv2"

export type OutgoingEmail = {
  to: string
  subject: string
  html: string
  text: string
}

export type SendResult =
  | { status: "SENT"; messageId: string | null }
  | { status: "SKIPPED"; reason: string }
  | { status: "FAILED"; error: string }

/** Messages "sent" while EMAIL_FIXTURE=1 (e2e and local). Never on Vercel. */
export const fixtureOutbox: OutgoingEmail[] = []

let client: SESv2Client | null = null

/**
 * SES_-prefixed settings: Vercel reserves AWS_* names. Without explicit keys
 * the SDK's default chain is used (handy locally with an AWS profile).
 */
function sesRegion(): string | undefined {
  return process.env.SES_REGION ?? process.env.AWS_REGION
}

function sesClient(): SESv2Client {
  if (!client) {
    const accessKeyId = process.env.SES_ACCESS_KEY_ID
    const secretAccessKey = process.env.SES_SECRET_ACCESS_KEY
    client = new SESv2Client({
      region: sesRegion(),
      ...(accessKeyId && secretAccessKey
        ? { credentials: { accessKeyId, secretAccessKey } }
        : {}),
    })
  }
  return client
}

/** True when invites can actually go out. The UI hides email fields otherwise. */
export function emailConfigured(): boolean {
  if (process.env.EMAIL_FIXTURE === "1") return true
  return Boolean(process.env.SES_FROM && sesRegion())
}

/**
 * Send one email through AWS SES (v2). Never throws: the caller records the
 * result, and a failed send must not fail the room write that triggered it.
 */
export async function sendEmail(message: OutgoingEmail): Promise<SendResult> {
  if (process.env.EMAIL_FIXTURE === "1") {
    fixtureOutbox.push(message)
    if (fixtureOutbox.length > 50) fixtureOutbox.shift()
    console.info(`[email:fixture] to=${message.to} subject=${message.subject}`)
    return { status: "SENT", messageId: null }
  }

  const from = process.env.SES_FROM
  if (!from || !sesRegion()) {
    return { status: "SKIPPED", reason: "SES_FROM or SES_REGION not set" }
  }

  try {
    const result = await sesClient().send(
      new SendEmailCommand({
        FromEmailAddress: from,
        Destination: { ToAddresses: [message.to] },
        Content: {
          Simple: {
            Subject: { Data: message.subject, Charset: "UTF-8" },
            Body: {
              Html: { Data: message.html, Charset: "UTF-8" },
              Text: { Data: message.text, Charset: "UTF-8" },
            },
          },
        },
        ...(process.env.SES_CONFIGURATION_SET
          ? { ConfigurationSetName: process.env.SES_CONFIGURATION_SET }
          : {}),
      })
    )
    return { status: "SENT", messageId: result.MessageId ?? null }
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error)
    console.error(`[email] SES send failed: ${text}`)
    return { status: "FAILED", error: text.slice(0, 500) }
  }
}
