import { HugeiconsIcon } from "@hugeicons/react"
import { ArrowRight01Icon } from "@hugeicons/core-free-icons"

import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import type { RoomMemberDto } from "@/server/rooms"

type MemberIdentityPickerProps = {
  members: RoomMemberDto[]
  pending?: boolean
  error?: string | null
  /** "That's me": a name someone added before this account joined. */
  onPickExisting: (memberId: string) => void
  /** "I'm not on the list": a new seat with the account's name. */
  onJoinAsNew: () => void
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("")
}

function MemberIdentityPicker({
  members,
  pending = false,
  error = null,
  onPickExisting,
  onJoinAsNew,
}: MemberIdentityPickerProps) {
  // A name tied to another account is theirs; only open ones can be taken.
  const open = members.filter((member) => !member.linked)

  return (
    <div className="flex flex-col gap-2">
      {open.length > 0 ? (
        <>
          <p className="group-label">Are you one of these?</p>
          <ul className="group-list">
            {open.map((member) => (
              <li key={member.id}>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => onPickExisting(member.id)}
                  className="group-row-hit w-full text-left disabled:opacity-50"
                >
                  <Avatar className="size-8">
                    <AvatarFallback className="bg-accent text-xs font-semibold text-accent-foreground">
                      {initials(member.name)}
                    </AvatarFallback>
                  </Avatar>
                  <span className="flex-1 text-[15px] font-medium">
                    {member.name}
                  </span>
                  <HugeiconsIcon
                    icon={ArrowRight01Icon}
                    size={16}
                    strokeWidth={2}
                    className="text-muted-foreground/60"
                  />
                </button>
              </li>
            ))}
          </ul>
          <button
            type="button"
            className="text-action mt-3 self-center text-[15px] disabled:opacity-50"
            disabled={pending}
            onClick={onJoinAsNew}
          >
            I&rsquo;m not on the list
          </button>
        </>
      ) : (
        <Button
          type="button"
          className="cta-lg"
          disabled={pending}
          onClick={onJoinAsNew}
        >
          {pending ? "Joining…" : "Join"}
        </Button>
      )}

      {error ? (
        <p className="text-[13px] text-destructive" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  )
}

export { MemberIdentityPicker }
export type { MemberIdentityPickerProps }
