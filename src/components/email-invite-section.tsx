import { useMemo, useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { HugeiconsIcon } from "@hugeicons/react"
import {
  CheckmarkCircle02Icon,
  Mail01Icon,
  MailSend01Icon,
} from "@hugeicons/core-free-icons"
import { toast } from "sonner"

import { ContactSuggestions } from "@/components/contact-suggestions"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { isEmail, normalizeEmail } from "@/lib/email-address"
import { applyRoom, refreshRoom } from "@/lib/room-updates"
import { contactKeys, useContacts, useEmailInvites } from "@/lib/use-contacts"
import { inviteRoomMembers } from "@/server/invites"
import { addRoomMembers } from "@/server/rooms"
import type { RoomMemberDto } from "@/server/rooms"

/**
 * "Invite by email" in the Invite sheet: everyone in the room whose seat is
 * not tied to an account yet. One email per person; a saved contact with the
 * same name fills the address in.
 */
export function EmailInviteSection({
  code,
  members,
  viewerMemberId,
  allowNew = false,
}: {
  code: string
  members: readonly RoomMemberDto[]
  /** House actor seat, passed through for permission checks. */
  viewerMemberId?: string | null
  /** Trips and bills: add someone new with their email from here. */
  allowNew?: boolean
}) {
  const enabled = useEmailInvites()
  const contacts = useContacts()
  const queryClient = useQueryClient()
  const [openId, setOpenId] = useState<string | null>(null)
  const [draft, setDraft] = useState("")
  const [error, setError] = useState<string | null>(null)

  const people = members.filter((member) => !member.mine && !member.linked)
  const linkedCount = members.filter(
    (member) => !member.mine && member.linked
  ).length

  const savedEmail = useMemo(() => {
    const map = new Map<string, string>()
    for (const contact of contacts) {
      if (!contact.email) continue
      const key = contact.name.toLowerCase()
      if (!map.has(key)) map.set(key, contact.email)
    }
    return map
  }, [contacts])

  const mutation = useMutation({
    mutationFn: (input: { memberId: string; email: string }) =>
      inviteRoomMembers({
        data: {
          code,
          ...(viewerMemberId ? { viewerMemberId } : {}),
          invites: [input],
        },
      }),
    onSuccess: async (result) => {
      const outcome = result.outcomes.at(0)
      setOpenId(null)
      setDraft("")
      switch (outcome?.status) {
        case "SENT":
          toast.success(
            outcome.linked
              ? "Invite sent. It's on their Split now."
              : "Invite sent"
          )
          break
        case "ALREADY_INVITED":
          toast.message("Already invited with that email")
          break
        case "LINKED_ONLY":
          toast.success("Saved. It's on their Split when they sign in.")
          break
        case "SKIPPED":
        case "FAILED":
          toast.error(
            "Saved, but the email didn't go out. Share the link instead."
          )
          break
        default:
          break
      }
      await Promise.all([
        refreshRoom(queryClient, code),
        queryClient.invalidateQueries({ queryKey: contactKeys.all }),
      ])
    },
    onError: (err) => {
      setError(err instanceof Error ? err.message : "Could not send the invite")
    },
  })

  if (!enabled) return null
  if (!allowNew && people.length === 0 && linkedCount === 0) return null

  function open(member: RoomMemberDto) {
    if (openId === member.id) {
      setOpenId(null)
      return
    }
    setOpenId(member.id)
    setDraft(savedEmail.get(member.name.toLowerCase()) ?? "")
    setError(null)
  }

  function send(memberId: string) {
    if (!isEmail(draft)) {
      setError("Check the email")
      return
    }
    mutation.mutate({ memberId, email: normalizeEmail(draft) })
  }

  return (
    <div className="mt-5 border-t border-border pt-4">
      <p className="text-[15px] font-medium">Invite by email</p>
      <p className="mt-0.5 text-[13px] leading-snug text-muted-foreground">
        {people.length > 0 || allowNew
          ? "They get a summary and it shows up on their Split, even before they open it."
          : "Everyone here is on Split."}
      </p>
      {people.length > 0 ? (
        <ul className="mt-2 flex flex-col">
          {people.map((member) => (
            <li
              key={member.id}
              className="border-b border-border last:border-b-0"
            >
              <button
                type="button"
                className="flex min-h-11 w-full items-center gap-2 text-left text-[15px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
                aria-expanded={openId === member.id}
                onClick={() => open(member)}
              >
                <span className="min-w-0 flex-1 truncate">{member.name}</span>
                {member.invited ? (
                  <span className="inline-flex items-center gap-1 text-[13px] text-muted-foreground">
                    <HugeiconsIcon
                      icon={Mail01Icon}
                      size={14}
                      strokeWidth={2}
                    />
                    Invited
                  </span>
                ) : (
                  <span className="text-action text-[13px]">Add email</span>
                )}
              </button>
              {openId === member.id ? (
                <form
                  className="flex flex-col gap-1.5 pb-3"
                  onSubmit={(event) => {
                    event.preventDefault()
                    send(member.id)
                  }}
                >
                  <Label
                    htmlFor={`invite-email-${member.id}`}
                    className="sr-only"
                  >
                    Email for {member.name}
                  </Label>
                  <div className="flex gap-2">
                    <Input
                      id={`invite-email-${member.id}`}
                      type="email"
                      inputMode="email"
                      autoComplete="off"
                      autoFocus
                      placeholder={`${member.name.toLowerCase()}@email.com`}
                      value={draft}
                      onChange={(event) => {
                        setDraft(event.target.value)
                        setError(null)
                      }}
                      aria-invalid={error ? true : undefined}
                      className="flex-1"
                    />
                    <Button
                      type="submit"
                      className="shrink-0 px-4"
                      disabled={!draft.trim() || mutation.isPending}
                    >
                      <HugeiconsIcon
                        icon={MailSend01Icon}
                        size={16}
                        strokeWidth={2}
                      />
                      Send
                    </Button>
                  </div>
                  {error ? (
                    <p className="text-[13px] text-destructive" role="alert">
                      {error}
                    </p>
                  ) : null}
                </form>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {allowNew ? (
        <NewPersonForm
          code={code}
          taken={members.map((member) => member.name)}
        />
      ) : null}
      {linkedCount > 0 ? (
        <p className="mt-2 inline-flex items-center gap-1 text-[13px] text-muted-foreground">
          <HugeiconsIcon
            icon={CheckmarkCircle02Icon}
            size={14}
            strokeWidth={2}
          />
          {linkedCount === 1 ? "1 person is" : `${linkedCount} people are`} on
          Split
        </p>
      ) : null}
    </div>
  )
}

/** Add someone who is not in the room yet, with the email to invite. */
function NewPersonForm({
  code,
  taken,
}: {
  code: string
  taken: readonly string[]
}) {
  const queryClient = useQueryClient()
  const [name, setName] = useState("")
  const [email, setEmail] = useState("")
  const [error, setError] = useState<string | null>(null)

  const mutation = useMutation({
    mutationFn: (person: { name: string; email: string }) =>
      addRoomMembers({
        data: { code, names: [person.name], invites: [person] },
      }),
    onSuccess: async (room, person) => {
      toast.success(`${person.name} added and invited`)
      setName("")
      setEmail("")
      await Promise.all([
        applyRoom(queryClient, room),
        queryClient.invalidateQueries({ queryKey: contactKeys.all }),
      ])
    },
    onError: (err) => {
      setError(err instanceof Error ? err.message : "Could not add them")
    },
  })

  function submit() {
    const trimmed = name.trim()
    if (!trimmed) {
      setError("Enter a name")
      return
    }
    if (taken.some((entry) => entry.toLowerCase() === trimmed.toLowerCase())) {
      setError("That name is already here. Use their row above.")
      return
    }
    if (!isEmail(email)) {
      setError("Check the email")
      return
    }
    setError(null)
    mutation.mutate({ name: trimmed, email: normalizeEmail(email) })
  }

  return (
    <form
      className="mt-3 flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      <p className="text-[13px] font-medium text-muted-foreground">
        Someone new
      </p>
      <div className="flex gap-2">
        <Label htmlFor="invite-new-name" className="sr-only">
          Name
        </Label>
        <Input
          id="invite-new-name"
          placeholder="Name"
          autoComplete="off"
          value={name}
          onChange={(event) => {
            setName(event.target.value)
            setError(null)
          }}
          className="w-2/5"
        />
        <Label htmlFor="invite-new-email" className="sr-only">
          Email
        </Label>
        <Input
          id="invite-new-email"
          type="email"
          inputMode="email"
          placeholder="Email"
          autoComplete="off"
          value={email}
          onChange={(event) => {
            setEmail(event.target.value)
            setError(null)
          }}
          className="min-w-0 flex-1"
        />
      </div>
      <ContactSuggestions
        query={name}
        exclude={taken}
        onPick={(contact) => {
          setName(contact.name)
          setEmail(contact.email ?? "")
          setError(null)
        }}
      />
      {error ? (
        <p className="text-[13px] text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      <Button
        type="submit"
        variant="secondary"
        disabled={mutation.isPending || !name.trim() || !email.trim()}
      >
        <HugeiconsIcon icon={MailSend01Icon} size={16} strokeWidth={2} />
        Add and invite
      </Button>
    </form>
  )
}
