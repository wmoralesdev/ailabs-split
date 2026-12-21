import { useMemo, useState } from "react"
import { createFileRoute, redirect } from "@tanstack/react-router"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { HugeiconsIcon } from "@hugeicons/react"
import {
  Cancel01Icon,
  Mail01Icon,
  UserAdd01Icon,
} from "@hugeicons/core-free-icons"
import { toast } from "sonner"

import { AppPage, AppShell } from "@/components/app-shell"
import { PullToRefresh } from "@/components/pull-to-refresh"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Skeleton } from "@/components/ui/skeleton"
import { searchContacts } from "@/lib/contact-search"
import type { ContactDto } from "@/lib/contact-search"
import { useOnlineStatus } from "@/lib/online-status"
import { isEmail, normalizeEmail, parsePersonEntry } from "@/lib/email-address"
import {
  contactKeys,
  contactsQueryOptions,
  useContactsQuery,
} from "@/lib/use-contacts"
import { deleteContact, saveContact } from "@/server/contacts"

export const Route = createFileRoute("/contacts")({
  beforeLoad: ({ context }) => {
    if (!context.userId) throw redirect({ to: "/" })
  },
  loader: ({ context }) => {
    void context.queryClient.prefetchQuery(contactsQueryOptions)
  },
  component: ContactsPage,
})

function ContactsPage() {
  const contactsQuery = useContactsQuery()
  const contacts = contactsQuery.data ?? []
  const showSkeleton = contactsQuery.isPending
  const queryClient = useQueryClient()
  const online = useOnlineStatus()
  const [query, setQuery] = useState("")
  const [editingId, setEditingId] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)

  const shown = useMemo(
    () =>
      query.trim()
        ? searchContacts(contacts, query, { limit: 200 })
        : [...contacts].sort((a, b) => a.name.localeCompare(b.name)),
    [contacts, query]
  )

  // What the search box would become as a new contact, when nobody matches.
  const suggestion = useMemo(
    () => addSuggestion(contacts, shown, query),
    [contacts, shown, query]
  )

  return (
    <AppShell>
      <PullToRefresh
        disabled={!online}
        onRefresh={() =>
          queryClient.invalidateQueries({ queryKey: contactKeys.all })
        }
      >
        <AppPage>
          <h1 className="font-display text-[34px] leading-tight font-bold tracking-tight">
            Contacts
          </h1>
          <p className="mt-1 text-[15px] leading-snug text-muted-foreground">
            Everyone you add to a bill, trip or house is saved here. Add an
            email and they get the invite.
          </p>

          <form
            className="mt-5 flex gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              if (suggestion && !adding) setAdding(true)
            }}
          >
            <Label htmlFor="contact-search" className="sr-only">
              Search contacts
            </Label>
            <Input
              id="contact-search"
              type="search"
              placeholder="Search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className="flex-1"
            />
            <Button
              type="button"
              variant="outline"
              className="shrink-0 border-transparent bg-card px-4 text-primary"
              onClick={() => {
                setAdding(true)
                setEditingId(null)
              }}
            >
              Add
            </Button>
          </form>

          {adding ? (
            <ContactForm
              onDone={() => setAdding(false)}
              onSaved={() => setQuery("")}
              initial={draftFromQuery(query)}
            />
          ) : suggestion ? (
            <AddSuggestion
              suggestion={suggestion}
              onAdded={() => setQuery("")}
              onEdit={() => {
                setAdding(true)
                setEditingId(null)
              }}
            />
          ) : null}

          {showSkeleton ? (
            <ContactsSkeleton />
          ) : shown.length === 0 ? (
            suggestion || adding ? null : (
              <p className="mt-8 text-center text-[15px] text-muted-foreground">
                {contacts.length === 0
                  ? "No contacts yet. They show up as you add people."
                  : "No one matches that."}
              </p>
            )
          ) : (
            <ul className="surface mt-4 flex flex-col px-4">
              {shown.map((contact) => (
                <li
                  key={contact.id}
                  className="border-b border-border last:border-b-0"
                >
                  {editingId === contact.id ? (
                    <ContactForm
                      contact={contact}
                      initial={{ name: contact.name, emails: contact.emails }}
                      onDone={() => setEditingId(null)}
                    />
                  ) : (
                    <button
                      type="button"
                      className="flex min-h-14 w-full items-center gap-3 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={() => {
                        setEditingId(contact.id)
                        setAdding(false)
                      }}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[16px] font-medium">
                          {contact.name}
                        </span>
                        <span className="flex min-w-0 items-baseline gap-1.5 text-[13px] text-muted-foreground">
                          <span className="truncate">
                            {contact.email ?? "No email"}
                          </span>
                          {contact.emails.length > 1 ? (
                            <span className="shrink-0 tabular-nums">
                              +{contact.emails.length - 1}
                            </span>
                          ) : null}
                        </span>
                      </span>
                      {contact.email ? (
                        <HugeiconsIcon
                          icon={Mail01Icon}
                          size={16}
                          strokeWidth={2}
                          className="shrink-0 text-muted-foreground"
                        />
                      ) : null}
                      {contact.timesUsed > 0 ? (
                        <span className="shrink-0 text-[13px] text-muted-foreground tabular-nums">
                          {contact.timesUsed}×
                        </span>
                      ) : null}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </AppPage>
      </PullToRefresh>
    </AppShell>
  )
}

function ContactsSkeleton() {
  return (
    <ul className="surface mt-4 flex flex-col px-4" aria-hidden>
      {Array.from({ length: 6 }, (_, index) => (
        <li
          key={index}
          className="flex min-h-14 items-center gap-3 border-b border-border py-2 last:border-b-0"
        >
          <span className="min-w-0 flex-1">
            <Skeleton className="h-4 w-36 rounded-md" />
            <Skeleton className="mt-1.5 h-3 w-48 rounded-md" />
          </span>
        </li>
      ))}
    </ul>
  )
}

type Suggestion = { name: string; email?: string }

/** Prefill for the add form: a typed email fills the email field too. */
function draftFromQuery(query: string): { name: string; emails: string[] } {
  const entry = parsePersonEntry(query)
  return { name: entry?.name ?? "", emails: entry?.email ? [entry.email] : [] }
}

/**
 * Offer to add what was typed when it isn't already a contact: always when
 * nothing matches, and for an email no saved contact has (even if names
 * partly match).
 */
function addSuggestion(
  contacts: readonly ContactDto[],
  shown: readonly ContactDto[],
  query: string
): Suggestion | null {
  const entry = parsePersonEntry(query)
  if (!entry) return null
  if (entry.email) {
    const email = normalizeEmail(entry.email)
    const taken = contacts.some((c) => c.emails.includes(email))
    return taken ? null : entry
  }
  if (shown.length > 0) return null
  const name = entry.name.toLowerCase()
  return contacts.some((c) => c.name.toLowerCase() === name) ? null : entry
}

function AddSuggestion({
  suggestion,
  onAdded,
  onEdit,
}: {
  suggestion: Suggestion
  onAdded: () => void
  onEdit: () => void
}) {
  const queryClient = useQueryClient()
  const add = useMutation({
    mutationFn: () =>
      saveContact({
        data: {
          name: suggestion.name,
          emails: suggestion.email ? [suggestion.email] : [],
        },
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: contactKeys.all })
      toast.success(`${suggestion.name} added`)
      onAdded()
    },
    onError: (err) =>
      toast.error(err instanceof Error ? err.message : "Could not add"),
  })

  return (
    <div className="surface mt-4 flex flex-col gap-3 p-4">
      <p className="text-[15px] text-muted-foreground">
        {suggestion.email
          ? "That email isn’t in your contacts yet."
          : "No one by that name yet."}
      </p>
      <div className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
          <HugeiconsIcon icon={UserAdd01Icon} size={18} strokeWidth={2} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[16px] font-medium">
            {suggestion.name}
          </span>
          <span className="block truncate text-[13px] text-muted-foreground">
            {suggestion.email ?? "No email"}
          </span>
        </span>
      </div>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          disabled={add.isPending}
          onClick={() => add.mutate()}
        >
          Add {suggestion.name}
        </Button>
        <Button type="button" variant="ghost" onClick={onEdit}>
          Edit first
        </Button>
      </div>
    </div>
  )
}

/** Up to this many addresses per contact. Matches the server schema. */
const MAX_EMAILS = 5

function ContactForm({
  contact,
  initial,
  onDone,
  onSaved,
}: {
  contact?: ContactDto
  initial: { name: string; emails: readonly string[] }
  onDone: () => void
  onSaved?: () => void
}) {
  const queryClient = useQueryClient()
  const [name, setName] = useState(initial.name)
  // Always at least one field; the first one is the main email.
  const [emails, setEmails] = useState<string[]>(
    initial.emails.length ? [...initial.emails] : [""]
  )
  const [error, setError] = useState<string | null>(null)
  const idBase = contact?.id ?? "new"

  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: contactKeys.all })

  const filled = emails.map((value) => value.trim()).filter(Boolean)

  const save = useMutation({
    mutationFn: () =>
      saveContact({
        data: {
          ...(contact ? { id: contact.id } : {}),
          name,
          emails: filled,
        },
      }),
    onSuccess: async () => {
      await refresh()
      onSaved?.()
      onDone()
    },
    onError: (err) =>
      setError(err instanceof Error ? err.message : "Could not save"),
  })

  const remove = useMutation({
    mutationFn: () => {
      if (!contact) throw new Error("Nothing to delete")
      return deleteContact({ data: { id: contact.id } })
    },
    onSuccess: async () => {
      await refresh()
      toast.success(`${contact?.name ?? "Contact"} deleted`)
      onDone()
    },
    onError: (err) =>
      setError(err instanceof Error ? err.message : "Could not delete"),
  })

  function setEmailAt(index: number, value: string) {
    setEmails((current) =>
      current.map((entry, i) => (i === index ? value : entry))
    )
  }

  function removeEmailAt(index: number) {
    setEmails((current) => {
      const next = current.filter((_, i) => i !== index)
      return next.length ? next : [""]
    })
  }

  function submit() {
    if (!name.trim()) {
      setError("Enter a name")
      return
    }
    const bad = filled.find((value) => !isEmail(value))
    if (bad) {
      setError(`Check ${bad}`)
      return
    }
    const normalized = filled.map(normalizeEmail)
    if (new Set(normalized).size !== normalized.length) {
      setError("That email is in the list twice")
      return
    }
    setError(null)
    save.mutate()
  }

  return (
    <form
      className={
        contact
          ? "flex flex-col gap-2 py-3"
          : "surface mt-4 flex flex-col gap-2 p-4"
      }
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      <Label htmlFor={`contact-name-${idBase}`}>Name</Label>
      <Input
        id={`contact-name-${idBase}`}
        value={name}
        autoFocus
        autoComplete="off"
        onChange={(event) => setName(event.target.value)}
      />
      <Label htmlFor={`contact-email-${idBase}-0`} className="mt-1">
        {emails.length > 1
          ? "Emails (the first one gets invites)"
          : "Email (optional)"}
      </Label>
      {emails.map((value, index) => (
        <div key={index} className="flex items-center gap-1">
          <Input
            id={`contact-email-${idBase}-${index}`}
            type="email"
            inputMode="email"
            autoComplete="off"
            placeholder={index === 0 ? "name@email.com" : "Another email"}
            aria-label={index === 0 ? undefined : `Email ${index + 1}`}
            value={value}
            onChange={(event) => setEmailAt(index, event.target.value)}
            className="min-w-0 flex-1"
          />
          {emails.length > 1 || value ? (
            <button
              type="button"
              aria-label={`Remove ${value.trim() || "this email"}`}
              className="icon-hit size-10 shrink-0 text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => removeEmailAt(index)}
            >
              <HugeiconsIcon icon={Cancel01Icon} size={16} strokeWidth={2} />
            </button>
          ) : null}
        </div>
      ))}
      {emails.length < MAX_EMAILS && emails.every((value) => value.trim()) ? (
        <button
          type="button"
          className="self-start py-1 text-[15px] text-primary outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => setEmails((current) => [...current, ""])}
        >
          Add another email
        </button>
      ) : null}
      {error ? (
        <p className="text-[13px] text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      <div className="mt-1 flex items-center gap-2">
        <Button type="submit" disabled={save.isPending}>
          Save
        </Button>
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        {contact ? (
          <button
            type="button"
            className="ml-auto text-[15px] text-destructive"
            disabled={remove.isPending}
            onClick={() => remove.mutate()}
          >
            Delete
          </button>
        ) : null}
      </div>
    </form>
  )
}
