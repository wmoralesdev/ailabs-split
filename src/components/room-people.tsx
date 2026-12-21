import { useEffect, useRef, useState } from "react"
import { Link } from "@tanstack/react-router"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { HugeiconsIcon } from "@hugeicons/react"
import { Add01Icon, ArrowRight01Icon } from "@hugeicons/core-free-icons"
import { toast } from "sonner"

import { ContactSuggestions } from "@/components/contact-suggestions"
import { BillPersonSheet } from "@/components/dinner/bill-person-sheet"
import { InvitePanel } from "@/components/invite-panel"
import { MyPayLine, PayProfileSheet } from "@/components/pay-profile-sheet"
import { RoomExitControl } from "@/components/room-exit-control"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { parsePeopleDraft } from "@/lib/people-draft"
import type { PersonInvite } from "@/lib/people-draft"
import { rememberRecentTrip } from "@/lib/recent-trips"
import { roomKeys } from "@/lib/room-query"
import { parseRoomKind } from "@/lib/room-kind"
import { useEmailInvites } from "@/lib/use-contacts"
import {
  addRoomMembers,
  removeRoomMember,
  renameRoom,
  renameRoomMember,
} from "@/server/rooms"
import type { RoomDto } from "@/server/rooms"

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("")
}

/** Why this person can't come off the trip, or null when they can. */
function tripRemoveBlockReason(
  room: RoomDto,
  memberId: string,
  selfMemberId: string
): string | null {
  if (memberId === selfMemberId) return "That's you on this device."
  if (room.members.length <= 1) return "Keep at least one person."
  if (room.expenses.some((expense) => expense.paidById === memberId)) {
    return "They paid for an expense. Change who paid first."
  }
  if (
    room.expenses.some((expense) =>
      expense.shares.some((share) => share.memberId === memberId)
    )
  ) {
    return "They're on an expense. Take them off it to remove them."
  }
  if (
    room.settlements.some(
      (settlement) =>
        settlement.fromMemberId === memberId ||
        settlement.toMemberId === memberId
    )
  ) {
    return "Undo their payments first."
  }
  return null
}

/** The trip's name as the page heading, edited in place. */
export function TripTitle({
  room,
  editable,
}: {
  room: RoomDto
  editable: boolean
}) {
  const queryClient = useQueryClient()
  const [value, setValue] = useState(room.name)
  useEffect(() => setValue(room.name), [room.name])
  const rename = useMutation({
    mutationFn: (name: string) =>
      renameRoom({ data: { code: room.code, name } }),
    onSuccess: async (next) => {
      rememberRecentTrip({ code: next.code, name: next.name, kind: next.kind })
      await queryClient.invalidateQueries({
        queryKey: roomKeys.room(room.code),
      })
      toast.success("Trip renamed")
    },
    onError: (error) => {
      setValue(room.name)
      toast.error(
        error instanceof Error ? error.message : "Could not rename the trip"
      )
    },
  })

  if (!editable) {
    return (
      <h1 className="truncate font-display text-[34px] leading-tight font-bold tracking-tight">
        {room.name}
      </h1>
    )
  }

  function commit() {
    const trimmed = value.trim()
    if (!trimmed) {
      setValue(room.name)
      return
    }
    if (trimmed === room.name) return
    rename.mutate(trimmed)
  }

  return (
    <h1 className="min-w-0">
      <input
        aria-label="Trip name"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return
          event.preventDefault()
          event.currentTarget.blur()
        }}
        placeholder="Name this trip"
        maxLength={60}
        autoComplete="off"
        enterKeyHint="done"
        className="-mx-2 w-[calc(100%+1rem)] rounded-xl bg-transparent px-2 font-display text-[34px] leading-tight font-bold tracking-tight transition-colors outline-none placeholder:text-muted-foreground hover:bg-muted/60 focus-visible:bg-card focus-visible:ring-2 focus-visible:ring-ring"
      />
    </h1>
  )
}

/**
 * People tab for a trip or a bill: the invite, who's in, your own seat, and
 * hiding or deleting the room. Everything about "who" in one place.
 */
export function RoomPeople({
  room,
  memberId,
  switchIdentity,
}: {
  room: RoomDto
  memberId: string
  switchIdentity: () => void
}) {
  const kind = parseRoomKind(room.kind)
  const me = room.members.find((member) => member.id === memberId) ?? null
  const [payOpen, setPayOpen] = useState(false)
  const count = room.members.length
  const where = kind === "DINNER" ? "at the table" : "on this trip"
  const editTrip = kind === "TRIP" && room.canEdit

  const queryClient = useQueryClient()
  const inputRef = useRef<HTMLInputElement>(null)
  const [draft, setDraft] = useState("")
  const [editingId, setEditingId] = useState<string | null>(null)
  const [payMemberId, setPayMemberId] = useState<string | null>(null)
  const editing = room.members.find((member) => member.id === editingId) ?? null
  const payMember =
    room.members.find((member) => member.id === payMemberId) ?? null
  const emailInvites = useEmailInvites()

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: roomKeys.room(room.code) })

  const addMutation = useMutation({
    mutationFn: (input: { names: string[]; invites: PersonInvite[] }) =>
      addRoomMembers({
        data: {
          code: room.code,
          names: input.names,
          invites: emailInvites ? input.invites : [],
        },
      }),
    onSuccess: invalidate,
    onError: (error) => {
      toast.error(
        error instanceof Error ? error.message : "Could not add people"
      )
    },
  })

  const renameMutation = useMutation({
    mutationFn: (input: { name: string; email?: string }) => {
      if (!editingId) throw new Error("Person not found")
      return renameRoomMember({
        data: {
          code: room.code,
          memberId: editingId,
          name: input.name,
          email: emailInvites ? input.email : undefined,
        },
      })
    },
    onSuccess: async () => {
      setEditingId(null)
      await invalidate()
    },
    onError: (error) => {
      toast.error(
        error instanceof Error ? error.message : "Could not save the name"
      )
    },
  })

  const removeMutation = useMutation({
    mutationFn: async (target: { memberId: string; name: string }) => {
      await removeRoomMember({
        data: { code: room.code, memberId: target.memberId },
      })
      return target
    },
    onSuccess: async (target) => {
      setEditingId(null)
      await invalidate()
      toast.success(`${target.name} removed`)
    },
    onError: (error) => {
      toast.error(
        error instanceof Error ? error.message : "Could not remove this person"
      )
    },
  })

  function submitNames() {
    const parsed = parsePeopleDraft(
      draft,
      room.members.map((member) => member.name)
    )
    setDraft("")
    inputRef.current?.focus()
    if (parsed.names.length === 0) return
    addMutation.mutate(parsed)
  }

  const saving = renameMutation.isPending || removeMutation.isPending

  return (
    <main className="page-gutter mx-auto max-w-content pt-2">
      <TripTitle room={room} editable={editTrip} />
      <p className="mt-0.5 text-[15px] text-muted-foreground">
        People · {count} {where}
      </p>

      <InvitePanel
        code={room.code}
        name={room.name}
        kind={room.kind}
        members={room.canEdit ? room.members : undefined}
      />

      <section className="mt-8" aria-labelledby="who-heading">
        <h2 id="who-heading" className="group-label">
          {kind === "DINNER" ? "At the table" : "On the trip"}
        </h2>
        <ul className="group-list mt-1">
          {room.members.map((member) => {
            const self = member.id === memberId
            return (
              <li key={member.id} className="group-row gap-3">
                <span
                  aria-hidden
                  className={
                    self
                      ? "flex size-9 shrink-0 items-center justify-center rounded-full bg-primary text-[12px] font-semibold text-primary-foreground"
                      : "flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-[12px] font-semibold text-foreground"
                  }
                >
                  {initials(member.name)}
                </span>
                {self ? (
                  <>
                    <button
                      type="button"
                      className="min-w-0 flex-1 rounded-sm py-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={() => setPayOpen(true)}
                    >
                      <span className="block truncate text-[15px] font-medium">
                        {member.name}
                        <span className="font-normal text-muted-foreground">
                          {" "}
                          · you
                        </span>
                      </span>
                      <MyPayLine pay={member.pay ?? null} />
                    </button>
                    <button
                      type="button"
                      onClick={switchIdentity}
                      className="text-action min-h-11 shrink-0 px-1 text-[15px]"
                    >
                      Not you?
                    </button>
                  </>
                ) : editTrip ? (
                  <button
                    type="button"
                    aria-label={`Edit ${member.name}`}
                    className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => setEditingId(member.id)}
                  >
                    <span className="min-w-0 flex-1 truncate text-[15px] font-medium">
                      {member.name}
                    </span>
                    <HugeiconsIcon
                      icon={ArrowRight01Icon}
                      size={16}
                      strokeWidth={2}
                      className="shrink-0 text-muted-foreground"
                    />
                  </button>
                ) : (
                  <span className="min-w-0 flex-1 truncate text-[15px] font-medium">
                    {member.name}
                  </span>
                )}
              </li>
            )
          })}
        </ul>
        {editTrip ? (
          <div className="mt-3">
            <form
              className="flex gap-2"
              onSubmit={(event) => {
                event.preventDefault()
                submitNames()
              }}
            >
              <Label htmlFor="trip-add-person" className="sr-only">
                Add people
              </Label>
              <Input
                ref={inputRef}
                id="trip-add-person"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                placeholder={
                  emailInvites ? "Add a name or email" : "Add a name"
                }
                autoComplete="off"
                enterKeyHint="done"
                className="flex-1"
              />
              <Button
                type="submit"
                className="shrink-0 px-4"
                disabled={!draft.trim() || addMutation.isPending}
              >
                <HugeiconsIcon icon={Add01Icon} size={16} strokeWidth={2} />
                Add
              </Button>
            </form>
            <ContactSuggestions
              className="mt-2.5"
              query={draft}
              exclude={room.members.map((member) => member.name)}
              onPick={(contact) => {
                setDraft("")
                addMutation.mutate({
                  names: [contact.name],
                  invites: contact.email
                    ? [{ name: contact.name, email: contact.email }]
                    : [],
                })
              }}
            />
            <p className="group-footer">
              Tap someone to rename or remove them.
            </p>
          </div>
        ) : null}
        {kind === "DINNER" && room.canEdit ? (
          <p className="group-footer">
            Add or rename people on the{" "}
            <Link
              to="/r/$code"
              params={{ code: room.code }}
              className="font-medium text-primary underline-offset-4 hover:underline"
            >
              bill
            </Link>
            , next to the items.
          </p>
        ) : null}
      </section>

      <div className="mt-8 mb-4">
        <RoomExitControl
          code={room.code}
          name={room.name}
          kind={room.kind}
          owned={room.owned}
          placement="page"
        />
      </div>

      {editTrip ? (
        <BillPersonSheet
          place="trip"
          member={editing}
          open={editingId != null}
          saving={saving}
          assignedCount={0}
          assignedAmountCents={0}
          currency={room.currency}
          blockReason={
            editing ? tripRemoveBlockReason(room, editing.id, memberId) : null
          }
          onOpenChange={(open) => {
            if (!open && !saving) setEditingId(null)
          }}
          onRename={(name) => renameMutation.mutate({ name })}
          onPickContact={(contact) =>
            renameMutation.mutate({
              name: contact.name,
              email: contact.email ?? undefined,
            })
          }
          otherNames={room.members
            .filter((member) => member.id !== editingId)
            .map((member) => member.name)}
          onPayDetails={() => {
            if (!editing) return
            setEditingId(null)
            setPayMemberId(editing.id)
          }}
          onRemove={() => {
            if (!editing) return
            removeMutation.mutate({ memberId: editing.id, name: editing.name })
          }}
        />
      ) : null}
      <PayProfileSheet
        room={room}
        member={payMember}
        viewerMemberId={memberId}
        open={payMember !== null}
        onOpenChange={(open) => {
          if (!open) setPayMemberId(null)
        }}
      />
      <PayProfileSheet
        room={room}
        member={payOpen ? me : null}
        viewerMemberId={memberId}
        open={payOpen && me != null}
        onOpenChange={setPayOpen}
      />
    </main>
  )
}
