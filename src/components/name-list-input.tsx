import { useState } from "react"
import { HugeiconsIcon } from "@hugeicons/react"
import { Cancel01Icon, Mail01Icon } from "@hugeicons/core-free-icons"

import { ChipRow } from "@/components/chip-row"
import { ContactSuggestions } from "@/components/contact-suggestions"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { isEmail, normalizeEmail } from "@/lib/email-address"
import { parsePeopleDraft } from "@/lib/people-draft"

type NameListInputProps = {
  id: string
  label: string
  names: string[]
  draft: string
  onNamesChange: (names: string[]) => void
  onDraftChange: (draft: string) => void
  placeholder?: string
  hint?: string
  error?: string | null
  /** Names already in the room; shown first and not removable. */
  fixed?: string[]
  /**
   * Email per added name (key: lowercased name). When set, people can be
   * added as "Name <email>" or by email, and tapping a chip edits its email.
   */
  emails?: Record<string, string>
  onEmailsChange?: (emails: Record<string, string>) => void
  /** Show contact chips under the field. */
  suggestContacts?: boolean
}

/** Chips plus one labelled field; Enter, comma or Add commits the name. */
export function NameListInput({
  id,
  label,
  names,
  draft,
  onNamesChange,
  onDraftChange,
  placeholder = "Name",
  hint,
  error,
  fixed = [],
  emails,
  onEmailsChange,
  suggestContacts = false,
}: NameListInputProps) {
  const withEmail = Boolean(emails && onEmailsChange)
  const [editing, setEditing] = useState<string | null>(null)
  const [emailDraft, setEmailDraft] = useState("")
  const [emailError, setEmailError] = useState<string | null>(null)

  function addPeople(
    people: Array<{ name: string; email?: string }>,
    nextDraft = ""
  ) {
    const taken = new Set(
      [...fixed, ...names].map((name) => name.toLowerCase())
    )
    const added = people.filter((person) => !taken.has(person.name.toLowerCase()))
    if (added.length > 0) onNamesChange([...names, ...added.map((p) => p.name)])
    if (withEmail && emails && onEmailsChange) {
      const next = { ...emails }
      let changed = false
      for (const person of people) {
        if (!person.email) continue
        next[person.name.toLowerCase()] = person.email
        changed = true
      }
      if (changed) onEmailsChange(next)
    }
    onDraftChange(nextDraft)
  }

  function commit() {
    if (!draft.trim()) return
    const parsed = parsePeopleDraft(draft, fixed)
    const emailByName = new Map(
      parsed.invites.map((row) => [row.name.toLowerCase(), row.email])
    )
    addPeople(
      parsed.names.map((name) => ({
        name,
        email: withEmail ? emailByName.get(name.toLowerCase()) : undefined,
      }))
    )
  }

  function removeName(name: string) {
    onNamesChange(names.filter((entry) => entry !== name))
    if (emails && onEmailsChange && emails[name.toLowerCase()]) {
      const next = { ...emails }
      delete next[name.toLowerCase()]
      onEmailsChange(next)
    }
    if (editing === name) setEditing(null)
  }

  function openEmail(name: string) {
    if (!withEmail) return
    setEditing(editing === name ? null : name)
    setEmailDraft(emails?.[name.toLowerCase()] ?? "")
    setEmailError(null)
  }

  function saveEmail() {
    if (!editing || !emails || !onEmailsChange) return
    const value = emailDraft.trim()
    const next = { ...emails }
    if (!value) {
      delete next[editing.toLowerCase()]
    } else if (!isEmail(value)) {
      setEmailError("Check the email")
      return
    } else {
      next[editing.toLowerCase()] = normalizeEmail(value)
    }
    onEmailsChange(next)
    setEditing(null)
  }

  const describedBy = [
    hint && !error ? `${id}-hint` : null,
    error ? `${id}-error` : null,
  ]
    .filter(Boolean)
    .join(" ")

  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      {fixed.length + names.length > 0 ? (
        <ChipRow role="list" aria-label="Added so far" bleed followEnd>
          {fixed.map((name) => (
            <li key={name} className="person-chip bg-muted">
              {name}
            </li>
          ))}
          {names.map((name) => {
            const email = emails?.[name.toLowerCase()]
            return (
              <li key={name} className="person-chip pr-0">
                {withEmail ? (
                  <button
                    type="button"
                    className="inline-flex items-center gap-1"
                    aria-pressed={editing === name}
                    aria-label={
                      email ? `${name}, ${email}. Edit email` : `Add email for ${name}`
                    }
                    onClick={() => openEmail(name)}
                  >
                    {name}
                    <HugeiconsIcon
                      icon={Mail01Icon}
                      size={12}
                      strokeWidth={2}
                      className={email ? "text-primary" : "text-muted-foreground/60"}
                    />
                  </button>
                ) : (
                  name
                )}
                <button
                  type="button"
                  onClick={() => removeName(name)}
                  className="icon-hit relative h-8 w-7 rounded-r-full after:absolute after:-inset-y-1.5 after:inset-x-0"
                  aria-label={`Remove ${name}`}
                >
                  <HugeiconsIcon icon={Cancel01Icon} size={12} strokeWidth={2.2} />
                </button>
              </li>
            )
          })}
        </ChipRow>
      ) : null}
      {editing ? (
        <div className="flex flex-col gap-1.5 rounded-xl bg-card p-3">
          <Label htmlFor={`${id}-email`} className="text-[13px]">
            Email for {editing}
          </Label>
          <div className="flex gap-2">
            <Input
              id={`${id}-email`}
              type="email"
              inputMode="email"
              autoComplete="off"
              autoFocus
              enterKeyHint="done"
              value={emailDraft}
              placeholder="name@email.com"
              onChange={(event) => {
                setEmailDraft(event.target.value)
                setEmailError(null)
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault()
                  saveEmail()
                }
                if (event.key === "Escape") setEditing(null)
              }}
              aria-invalid={emailError ? true : undefined}
              className="flex-1"
            />
            <Button type="button" className="shrink-0 px-4" onClick={saveEmail}>
              Done
            </Button>
          </div>
          <p
            className={
              emailError
                ? "text-[13px] text-destructive"
                : "text-[13px] text-muted-foreground"
            }
            role={emailError ? "alert" : undefined}
          >
            {emailError ?? "We email them an invite. Leave empty to skip."}
          </p>
        </div>
      ) : null}
      <div className="flex gap-2">
        <Input
          id={id}
          value={draft}
          autoComplete="off"
          enterKeyHint="done"
          onChange={(event) => onDraftChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === ",") {
              event.preventDefault()
              commit()
            }
          }}
          onBlur={commit}
          placeholder={placeholder}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
          className="flex-1"
        />
        <Button
          type="button"
          variant="outline"
          className="shrink-0 border-transparent bg-card px-4 text-primary disabled:text-muted-foreground disabled:opacity-100"
          onClick={commit}
          disabled={!draft.trim()}
        >
          Add
        </Button>
      </div>
      {suggestContacts ? (
        <ContactSuggestions
          query={draft}
          exclude={[...fixed, ...names]}
          onPick={(contact) =>
            addPeople([
              {
                name: contact.name,
                email: withEmail ? (contact.email ?? undefined) : undefined,
              },
            ])
          }
        />
      ) : null}
      {hint && !error ? (
        <p id={`${id}-hint`} className="text-[13px] leading-snug text-muted-foreground">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="text-[13px] leading-snug text-destructive" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  )
}
