import { useMemo, useState } from "react"
import { Link, createFileRoute, redirect } from "@tanstack/react-router"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { HugeiconsIcon } from "@hugeicons/react"
import { ArrowLeft01Icon, Mail01Icon } from "@hugeicons/core-free-icons"
import { toast } from "sonner"

import { AuthControls } from "@/components/auth-controls"
import { PageShell } from "@/components/page-shell"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { searchContacts } from "@/lib/contact-search"
import type { ContactDto } from "@/lib/contact-search"
import { isEmail } from "@/lib/email-address"
import { contactKeys, useContacts } from "@/lib/use-contacts"
import { deleteContact, saveContact } from "@/server/contacts"

export const Route = createFileRoute("/contacts")({
  beforeLoad: ({ context }) => {
    if (!context.userId) throw redirect({ to: "/" })
  },
  component: ContactsPage,
})

function ContactsPage() {
  const contacts = useContacts()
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

  return (
    <PageShell innerClassName="flex min-h-dvh flex-col pt-2 pb-10">
      <header className="flex h-11 items-center justify-between">
        <Link
          to="/"
          search={{ stay: true }}
          aria-label="Back"
          className="icon-hit -ml-2.5 size-11 text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <HugeiconsIcon icon={ArrowLeft01Icon} size={22} strokeWidth={2} />
        </Link>
        <AuthControls />
      </header>

      <h1 className="mt-3 font-display text-[34px] leading-tight font-bold tracking-tight">
        Contacts
      </h1>
      <p className="mt-1 text-[15px] leading-snug text-muted-foreground">
        Everyone you add to a bill, trip or house is saved here. Add an email
        and they get the invite.
      </p>

      <div className="mt-5 flex gap-2">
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
      </div>

      {adding ? (
        <ContactForm
          onDone={() => setAdding(false)}
          initial={{ name: query.trim(), email: "" }}
        />
      ) : null}

      {shown.length === 0 && !adding ? (
        <p className="mt-8 text-center text-[15px] text-muted-foreground">
          {contacts.length === 0
            ? "No contacts yet. They show up as you add people."
            : "No one matches that."}
        </p>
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
                  initial={{ name: contact.name, email: contact.email ?? "" }}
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
                    <span className="block truncate text-[13px] text-muted-foreground">
                      {contact.email ?? "No email"}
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
    </PageShell>
  )
}

function ContactForm({
  contact,
  initial,
  onDone,
}: {
  contact?: ContactDto
  initial: { name: string; email: string }
  onDone: () => void
}) {
  const queryClient = useQueryClient()
  const [name, setName] = useState(initial.name)
  const [email, setEmail] = useState(initial.email)
  const [error, setError] = useState<string | null>(null)
  const idBase = contact?.id ?? "new"

  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: contactKeys.all })

  const save = useMutation({
    mutationFn: () =>
      saveContact({
        data: {
          ...(contact ? { id: contact.id } : {}),
          name,
          email: email.trim(),
        },
      }),
    onSuccess: async () => {
      await refresh()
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

  function submit() {
    if (!name.trim()) {
      setError("Enter a name")
      return
    }
    if (email.trim() && !isEmail(email)) {
      setError("Check the email")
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
      <Label htmlFor={`contact-email-${idBase}`} className="mt-1">
        Email (optional)
      </Label>
      <Input
        id={`contact-email-${idBase}`}
        type="email"
        inputMode="email"
        autoComplete="off"
        placeholder="name@email.com"
        value={email}
        onChange={(event) => setEmail(event.target.value)}
      />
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
