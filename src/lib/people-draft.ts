import { parsePersonEntry } from "@/lib/email-address"

export type PersonInvite = { name: string; email: string }

/**
 * Read a typed "add people" field: names, emails or "Name <email>", split
 * by comma or new line. Skips names already taken (case-insensitive).
 */
export function parsePeopleDraft(
  draft: string,
  taken: readonly string[] = []
): { names: string[]; invites: PersonInvite[] } {
  const seen = new Set(taken.map((name) => name.toLowerCase()))
  const names: string[] = []
  const invites: PersonInvite[] = []
  for (const part of draft.split(/[\n,]/)) {
    const person = parsePersonEntry(part)
    if (!person) continue
    const key = person.name.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    names.push(person.name)
    if (person.email) invites.push({ name: person.name, email: person.email })
  }
  return { names, invites }
}

/** Invites for the names still in the list, from a name → email map. */
export function invitesFor(
  names: readonly string[],
  emails: Readonly<Record<string, string>>
): PersonInvite[] {
  return names.flatMap((name) => {
    const email = emails[name.toLowerCase()]
    return email ? [{ name, email }] : []
  })
}
