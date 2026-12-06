import { useUser } from "@clerk/tanstack-react-start"
import { Link, useRouterState } from "@tanstack/react-router"
import { HugeiconsIcon } from "@hugeicons/react"
import { UserIcon } from "@hugeicons/core-free-icons"

import { openAuthModal } from "@/lib/auth-modal"
import { clerkDisplayName } from "@/lib/clerk-display-name"
import { clerkUiEnabled } from "@/lib/clerk-ui"
import { useSignedInUserId } from "@/lib/use-auth-user"
import { cn } from "@/lib/utils"

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("")
}

/** A round photo, or initials on the brand tint when there is none. */
export function Avatar({
  name,
  imageUrl,
  className,
}: {
  name: string
  imageUrl?: string | null
  className?: string
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-accent text-[13px] font-semibold text-accent-foreground",
        className
      )}
    >
      {imageUrl ? (
        <img
          src={imageUrl}
          alt=""
          className="size-full object-cover"
          referrerPolicy="no-referrer"
          draggable={false}
        />
      ) : initials(name) ? (
        initials(name)
      ) : (
        <HugeiconsIcon icon={UserIcon} size={16} strokeWidth={2} />
      )}
    </span>
  )
}

/** The signed-in account as Clerk JS knows it; empty while it loads or without Clerk. */
export type AccountProfile = {
  name: string
  email: string | null
  imageUrl: string | null
}

export function useAccountProfile(fallbackName = ""): AccountProfile {
  if (!clerkUiEnabled()) {
    return { name: fallbackName, email: null, imageUrl: null }
  }
  // Clerk is on for the whole session or not at all, so the hook order holds.
  return useClerkProfile(fallbackName)
}

function useClerkProfile(fallbackName: string): AccountProfile {
  const { user } = useUser()
  if (!user) return { name: fallbackName, email: null, imageUrl: null }
  const full = [user.firstName, user.lastName].filter(Boolean).join(" ").trim()
  return {
    name: full || clerkDisplayName(user) || fallbackName,
    email: user.primaryEmailAddress?.emailAddress ?? null,
    imageUrl: user.hasImage ? user.imageUrl : null,
  }
}

/** Top-bar account entry inside a room: the avatar to You, or Sign in for guests. */
export function AccountButton() {
  const userId = useSignedInUserId()
  const href = useRouterState({
    select: (state) => `${state.location.pathname}${state.location.searchStr}`,
  })

  if (!userId) {
    return (
      <button
        type="button"
        onClick={() => openAuthModal({ redirect: href || "/" })}
        className="text-action min-h-11 px-1 text-[15px]"
      >
        Sign in
      </button>
    )
  }

  return <SignedInAvatarLink />
}

function SignedInAvatarLink() {
  const profile = useAccountProfile()
  return (
    <Link
      to="/account"
      aria-label="You"
      className="inline-flex size-11 items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Avatar name={profile.name} imageUrl={profile.imageUrl} />
    </Link>
  )
}
