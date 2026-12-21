import { createServerFn } from "@tanstack/react-start"

import { signedIn } from "@/server/signed-in"

import {
  resolveEmailPrefs,
  saveEmailPrefsSchema,
} from "@/lib/email-notifications"
import type { EmailPrefs } from "@/lib/email-notifications"
import { prisma } from "@/lib/prisma"
import { assertRateLimit } from "@/lib/rate-limit"
import { getAuthUserId } from "@/server/auth-user.server"
import { primaryEmailForUser } from "@/server/clerk-users.server"
import { emailConfigured } from "@/server/email.server"

export type EmailSettingsDto = {
  prefs: EmailPrefs
  /** Where the emails go; null when the account has no verified primary email. */
  address: string | null
  /** False when this server can't send email at all. */
  sending: boolean
}

async function requireUser(): Promise<string> {
  const userId = await getAuthUserId()
  if (!userId) throw new Error("Sign in to change your emails")
  return userId
}

export const getEmailSettings = createServerFn({ method: "GET" })
  .middleware([signedIn])
  .handler(async (): Promise<EmailSettingsDto> => {
    const userId = await requireUser()
    // A strict read: showing defaults after a failed read would let the next
    // toggle overwrite real choices.
    const [row, address] = await Promise.all([
      prisma.emailPreference.findUnique({ where: { userId } }),
      primaryEmailForUser(userId),
    ])
    return {
      prefs: resolveEmailPrefs(row),
      address,
      sending: emailConfigured(),
    }
  })

export const saveEmailPrefs = createServerFn({ method: "POST" })
  .middleware([signedIn])
  .validator((data: unknown) => {
    const result = saveEmailPrefsSchema.safeParse(data)
    if (!result.success) {
      throw new Error(result.error.issues[0]?.message ?? "Invalid input")
    }
    return result.data
  })
  .handler(async ({ data }): Promise<EmailPrefs> => {
    const userId = await requireUser()
    assertRateLimit(`email-prefs:user:${userId}`, {
      limit: 60,
      windowMs: 60_000,
      label: "email setting changes",
    })
    const row = await prisma.$transaction(async (tx) => {
      const existing = await tx.emailPreference.findUnique({
        where: { userId },
      })
      const current = resolveEmailPrefs(existing)
      const pausedAll = data.pausedAll ?? current.pausedAll
      const settings = { ...current.enabled, ...data.enabled }
      return tx.emailPreference.upsert({
        where: { userId },
        create: { userId, pausedAll, settings },
        update: { pausedAll, settings },
      })
    })
    return resolveEmailPrefs(row)
  })
