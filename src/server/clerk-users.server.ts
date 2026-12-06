import { clerkClient } from "@clerk/tanstack-react-start/server"

import { normalizeEmail } from "@/lib/email-address"
import { parseClerkUserId } from "@/lib/auth-session"
import { e2eAuthEnabled, mapDevUserId } from "@/server/auth-user.server"

function clerkLookupsEnabled(): boolean {
  return !e2eAuthEnabled() && Boolean(process.env.CLERK_SECRET_KEY)
}

type ClerkEmail = {
  emailAddress: string
  verification: { status: string } | null
}

function verified(emails: ClerkEmail[]): string[] {
  return emails
    .filter((entry) => entry.verification?.status === "verified")
    .map((entry) => normalizeEmail(entry.emailAddress))
}

/**
 * The account that owns this verified email, if any. Dev (sk_test_) ids go
 * through DEV_USER_ID_MAP so local runs never write test ids onto prod rows.
 */
export async function findUserIdByEmail(email: string): Promise<string | null> {
  if (!clerkLookupsEnabled()) return null
  const target = normalizeEmail(email)
  try {
    const { data } = await clerkClient().users.getUserList({
      emailAddress: [target],
      limit: 5,
    })
    for (const user of data) {
      if (!verified(user.emailAddresses).includes(target)) continue
      const id = parseClerkUserId(user.id)
      if (!id) continue
      const mapped = mapDevUserId(id)
      // A test-instance id that maps to nothing must never land on a prod row.
      if (
        process.env.CLERK_SECRET_KEY?.startsWith("sk_test_") &&
        mapped === id
      ) {
        return null
      }
      return mapped
    }
    return null
  } catch {
    return null
  }
}

/** Verified emails on the signed-in account. Empty when Clerk is unavailable. */
export async function verifiedEmailsForUser(userId: string): Promise<string[]> {
  if (!clerkLookupsEnabled()) return []
  try {
    const user = await clerkClient().users.getUser(userId)
    return verified(user.emailAddresses)
  } catch {
    return []
  }
}

/** Where an account's emails go: its verified primary address, else null. */
export async function primaryEmailForUser(
  userId: string
): Promise<string | null> {
  if (!clerkLookupsEnabled()) return null
  try {
    const user = await clerkClient().users.getUser(userId)
    const primary = user.emailAddresses.find(
      (entry) => entry.id === user.primaryEmailAddressId
    )
    if (primary?.verification?.status !== "verified") return null
    return normalizeEmail(primary.emailAddress)
  } catch {
    return null
  }
}
