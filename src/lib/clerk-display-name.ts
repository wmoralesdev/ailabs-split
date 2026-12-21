export const CREATOR_NAME_MAX = 40

export type ClerkNameFields = {
  fullName?: string | null
  firstName?: string | null
  lastName?: string | null
  username?: string | null
  primaryEmailAddress?: { emailAddress: string } | null
}

function nonempty(value: string | null | undefined): string | undefined {
  const trimmed = value?.trim()
  return trimmed ? trimmed : undefined
}

function firstGivenName(value: string | null | undefined): string | undefined {
  const trimmed = nonempty(value)
  if (!trimmed) return undefined
  return trimmed.split(/\s+/)[0]
}

/** "maria.lopez@x.com" → "Maria": an email-only account still gets a name. */
function nameFromEmail(email: string | null | undefined): string | undefined {
  const local = nonempty(email?.split("@")[0])
  if (!local) return undefined
  const first = local.split(/[._+-]+/).find(Boolean)
  if (!first) return undefined
  return first.charAt(0).toUpperCase() + first.slice(1)
}

/**
 * The account's name in every room: firstName, else first word of fullName,
 * else username, else the email's first word. Last names stay out.
 */
export function clerkDisplayName(
  user: ClerkNameFields | null | undefined
): string {
  if (!user) return ""
  const name =
    nonempty(user.firstName) ??
    firstGivenName(user.fullName) ??
    nonempty(user.username) ??
    nameFromEmail(user.primaryEmailAddress?.emailAddress) ??
    ""
  return name.slice(0, CREATOR_NAME_MAX)
}
