/** Trimmed, lowercased email. Comparisons and storage always use this. */
export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase()
}

const EMAIL = /^[^\s@<>(),;:"[\]]+@[^\s@<>(),;:"[\]]+\.[^\s@<>(),;:"[\]]{2,}$/

export function isEmail(raw: string): boolean {
  const value = normalizeEmail(raw)
  return value.length <= 254 && EMAIL.test(value)
}

/** "h***@gmail.com" — enough to recognise, not enough to harvest. */
export function maskEmail(email: string): string {
  const [local, domain] = normalizeEmail(email).split("@")
  if (!local || !domain) return email
  return `${local.slice(0, 1)}***@${domain}`
}

/**
 * Split a typed entry into a name and an email. Accepts "Ana", "ana@x.com"
 * and "Ana <ana@x.com>". A bare email uses its local part as the name.
 */
export function parsePersonEntry(
  raw: string
): { name: string; email?: string } | null {
  const text = raw.trim()
  if (!text) return null
  const angled = /^(.*)<([^>]+)>\s*$/.exec(text)
  if (angled) {
    const email = angled[2].trim()
    const name = angled[1].trim().replace(/^"|"$/g, "")
    if (isEmail(email)) {
      return { name: name || nameFromEmail(email), email: normalizeEmail(email) }
    }
  }
  if (isEmail(text)) {
    return { name: nameFromEmail(text), email: normalizeEmail(text) }
  }
  return { name: text }
}

function nameFromEmail(email: string): string {
  const local = normalizeEmail(email).split("@")[0] ?? ""
  const first = local.split(/[._+-]/)[0] ?? local
  const name = first.replace(/\d+/g, "")
  if (!name) return local.slice(0, 40)
  return (name.charAt(0).toUpperCase() + name.slice(1)).slice(0, 40)
}
