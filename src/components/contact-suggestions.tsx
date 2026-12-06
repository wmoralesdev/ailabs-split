import { useMemo } from "react"
import { HugeiconsIcon } from "@hugeicons/react"
import { Mail01Icon } from "@hugeicons/core-free-icons"

import { ChipRow } from "@/components/chip-row"
import { searchContacts } from "@/lib/contact-search"
import type { ContactDto } from "@/lib/contact-search"
import { useContacts } from "@/lib/use-contacts"

/**
 * One row of contact chips under an "add people" field: the best matches
 * for what is typed, or the people you add most when the field is empty.
 * Tapping one adds that person (with their email when saved).
 */
export function ContactSuggestions({
  query,
  exclude,
  onPick,
  className,
}: {
  query: string
  exclude: readonly string[]
  onPick: (contact: ContactDto) => void
  className?: string
}) {
  const contacts = useContacts()
  const matches = useMemo(
    () => searchContacts(contacts, query, { exclude, limit: 6 }),
    [contacts, query, exclude]
  )
  if (matches.length === 0) return null

  return (
    <div className={className}>
      <p className="mb-1.5 text-[13px] text-muted-foreground">
        {query.trim() ? "Contacts" : "Suggested"}
      </p>
      <ChipRow role="list" aria-label="Suggested people" bleed>
        {matches.map((contact) => (
          <li key={contact.id}>
            <button
              type="button"
              className="person-chip"
              // Keep focus in the field so its blur does not commit the draft first.
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => onPick(contact)}
              aria-label={`Add ${contact.name}${contact.email ? `, ${contact.email}` : ""}`}
            >
              {contact.name}
              {contact.email ? (
                <HugeiconsIcon
                  icon={Mail01Icon}
                  size={12}
                  strokeWidth={2}
                  className="text-muted-foreground"
                />
              ) : null}
            </button>
          </li>
        ))}
      </ChipRow>
    </div>
  )
}
