import { toast } from "sonner"

import { parseRoomKind, roomKindNoun } from "@/lib/room-kind"
import type { RoomKind } from "@/lib/room-kind"

const FALLBACK_ORIGIN = "https://split.ailabs.sv"

function appOrigin(): string {
  return typeof window !== "undefined"
    ? window.location.origin
    : FALLBACK_ORIGIN
}

/** Public invite URL for a trip. Opening it still needs an account. */
export function inviteLink(tripCode: string): string {
  return new URL(`/r/${tripCode.toUpperCase()}`, appOrigin()).toString()
}

export async function copyText(text: string): Promise<void> {
  await navigator.clipboard.writeText(text)
}

export type ShareInviteResult = "shared" | "copied" | "cancelled"

/**
 * Prefer the OS share sheet; fall back to copying the invite link.
 * AbortError (user dismissed the sheet) is returned as "cancelled".
 */
export async function shareOrCopyInvite(opts: {
  code: string
  name: string
  kind?: RoomKind
  /** Line shown above the link; defaults to the join invitation. */
  text?: string
}): Promise<ShareInviteResult> {
  const url = inviteLink(opts.code)
  const title = opts.name
  const noun = roomKindNoun(parseRoomKind(opts.kind ?? "TRIP"))
  const text =
    opts.text ?? `Join "${opts.name}" on Split — ${noun} code ${opts.code}`

  if (
    typeof navigator !== "undefined" &&
    typeof navigator.share === "function"
  ) {
    try {
      await navigator.share({ title, text, url })
      return "shared"
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        return "cancelled"
      }
      // Share failed (unsupported payload, permission, etc.) — copy instead.
    }
  }

  await copyText(opts.text ? `${opts.text}\n${url}` : url)
  return "copied"
}

/** Share a room's link (optionally with a line such as a reminder); toast when copied. */
export async function shareRoomLink(opts: {
  code: string
  name: string
  kind?: RoomKind
  text?: string
}): Promise<void> {
  try {
    const result = await shareOrCopyInvite(opts)
    if (result === "copied") toast.success("Link copied")
  } catch {
    toast.error("Could not share the link")
  }
}
