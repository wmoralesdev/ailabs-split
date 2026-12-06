/** A saved contact as the client sees it (only the owner's own data). */
export type ContactDto = {
  id: string
  name: string
  /** Main email, used for invites. Same as emails[0]. */
  email: string | null
  /** Every address for this person, main first. */
  emails: string[]
  timesUsed: number
  lastUsedAt: string
}

/** All of a contact's addresses, main first, even on rows saved before extras. */
export function contactEmails(row: {
  email: string | null
  emails?: readonly string[] | null
}): string[] {
  const list = [...(row.email ? [row.email] : []), ...(row.emails ?? [])]
  return [...new Set(list)]
}

const DAY_MS = 24 * 60 * 60 * 1000

/** Used often and recently ranks first. Only orders results; never shown. */
export function contactScore(contact: ContactDto, now = Date.now()): number {
  const ageDays = Math.max(
    0,
    (now - new Date(contact.lastUsedAt).getTime()) / DAY_MS
  )
  const recency = 1 / (1 + ageDays / 30)
  return contact.timesUsed * 2 + recency * 5 + (contact.email ? 1 : 0)
}

function fold(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim()
}

/** 3 = name starts with it, 2 = a word starts with it, 1 = contains, 0 = no. */
function matchRank(contact: ContactDto, query: string): number {
  const name = fold(contact.name)
  const emails = contact.emails.map(fold)
  if (name.startsWith(query) || emails.some((e) => e.startsWith(query))) {
    return 3
  }
  if (name.split(/\s+/).some((word) => word.startsWith(query))) return 2
  if (name.includes(query) || emails.some((e) => e.includes(query))) return 1
  return 0
}

/**
 * Contacts for a typed query, best first. Skips names already in the room.
 * An empty query returns the top contacts by score.
 */
export function searchContacts(
  contacts: readonly ContactDto[],
  query: string,
  opts: { exclude?: readonly string[]; limit?: number; now?: number } = {}
): ContactDto[] {
  const q = fold(query)
  const excluded = new Set((opts.exclude ?? []).map(fold))
  const now = opts.now ?? Date.now()
  return contacts
    .filter((contact) => !excluded.has(fold(contact.name)))
    .map((contact) => ({
      contact,
      rank: q ? matchRank(contact, q) : 1,
      score: contactScore(contact, now),
    }))
    .filter((row) => row.rank > 0)
    .sort((a, b) => b.rank - a.rank || b.score - a.score)
    .slice(0, opts.limit ?? 6)
    .map((row) => row.contact)
}
