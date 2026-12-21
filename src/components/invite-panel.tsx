import { useState } from "react"
import { HugeiconsIcon } from "@hugeicons/react"
import { Share01Icon } from "@hugeicons/core-free-icons"
import { toast } from "sonner"

import { EmailInviteSection } from "@/components/email-invite-section"
import { Button } from "@/components/ui/button"
import { copyText, shareOrCopyInvite } from "@/lib/invite-link"
import { parseRoomKind, roomKindNoun } from "@/lib/room-kind"
import type { RoomKind } from "@/lib/room-kind"
import type { RoomMemberDto } from "@/server/rooms"

function joinHint(kind: RoomKind): string {
  switch (kind) {
    case "DINNER":
    case "TRIP":
      return "They open the link or type the code, then pick their name."
    case "HOUSEHOLD":
      return "They open the link, sign in, and join as a housemate or guest."
    default: {
      const _never: never = kind
      throw new Error(`Unknown room kind: ${String(_never)}`)
    }
  }
}

/**
 * The room's sharing, inline on its People tab: the code and link for the
 * group and email invites.
 */
export function InvitePanel({
  code,
  name,
  kind,
  members,
  viewerMemberId,
}: {
  code: string
  name: string
  kind: RoomKind
  /** Room seats; adds "Invite by email" for those not on Split yet. */
  members?: readonly RoomMemberDto[]
  /** House actor seat, sent with invites for permission checks. */
  viewerMemberId?: string | null
}) {
  const parsed = parseRoomKind(kind)
  const noun = roomKindNoun(parsed)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState<"code" | null>(null)

  function flash(which: "code") {
    setCopied(which)
    window.setTimeout(() => setCopied(null), 1500)
  }

  async function onShare() {
    if (busy) return
    setBusy(true)
    try {
      const result = await shareOrCopyInvite({ code, name, kind: parsed })
      if (result === "copied") toast.success("Invite link copied")
    } catch {
      toast.error(`Could not share the ${noun}`)
    } finally {
      setBusy(false)
    }
  }

  async function onCopyCode() {
    await copyText(code)
    flash("code")
  }

  return (
    <section aria-labelledby="invite-heading" className="mt-5">
      <div className="rounded-3xl bg-card px-4 pt-5 pb-4">
        <h2
          id="invite-heading"
          className="font-display text-[22px] leading-tight font-bold tracking-tight"
        >
          Invite to {name}
        </h2>
        <p className="mt-0.5 text-[15px] leading-snug text-muted-foreground">
          {joinHint(parsed)}
        </p>

        <button
          type="button"
          onClick={() => void onCopyCode()}
          className="mt-4 flex w-full flex-col items-center gap-1 rounded-2xl bg-muted py-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={`Copy ${noun} code ${code}`}
        >
          <span className="font-display text-[30px] leading-none font-bold tracking-[0.2em] tabular-nums">
            {code}
          </span>
          <span className="text-[13px] font-medium text-muted-foreground">
            {copied === "code" ? "Code copied" : "Tap to copy the code"}
          </span>
        </button>

        <Button
          type="button"
          className="cta-lg mt-3 w-full"
          disabled={busy}
          onClick={() => void onShare()}
        >
          <HugeiconsIcon icon={Share01Icon} size={18} strokeWidth={2} />
          Share invite link
        </Button>
      </div>

      {members ? (
        <EmailInviteSection
          code={code}
          members={members}
          viewerMemberId={viewerMemberId}
          allowNew={parsed !== "HOUSEHOLD"}
        />
      ) : null}
    </section>
  )
}
