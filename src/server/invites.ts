import { createServerFn } from "@tanstack/react-start"

import { signedIn } from "@/server/signed-in"
import type { ZodType } from "zod"

import { assertHostDinnerEdit } from "@/lib/dinner-bill"
import { prisma } from "@/lib/prisma"
import { assertRateLimit } from "@/lib/rate-limit"
import { parseRoomKind } from "@/lib/room-kind"
import { acceptInviteSchema, inviteRoomMembersSchema } from "@/lib/schemas"
import { getAuthUserId } from "@/server/auth-user.server"
import { emailConfigured } from "@/server/email.server"
import {
  acceptInviteToken,
  inviteSeats,
  rememberContacts,
} from "@/server/invites.server"
import type { InviteOutcome } from "@/server/invites.server"

function parseOrThrow<T>(schema: ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data)
  if (!result.success) {
    throw new Error(result.error.issues[0]?.message ?? "Invalid input")
  }
  return result.data
}

/** Whether email invites can go out here. The UI hides email fields when not. */
export const getInviteSettings = createServerFn({ method: "GET" })
  .middleware([signedIn])
  .handler(async (): Promise<{ email: boolean }> => ({
    email: emailConfigured(),
  }))

/**
 * Email people already in a room (the Invite sheet). Only someone signed in
 * with a seat (or the owner) can invite; a seat gets one email per address.
 */
export const inviteRoomMembers = createServerFn({ method: "POST" })
  .middleware([signedIn])
  .validator((data: unknown) => parseOrThrow(inviteRoomMembersSchema, data))
  .handler(async ({ data }): Promise<{ outcomes: InviteOutcome[] }> => {
    const userId = await getAuthUserId()
    if (!userId) throw new Error("Sign in to send invites")
    assertRateLimit(`invite:user:${userId}`, {
      limit: 40,
      windowMs: 60 * 60_000,
      label: "invites",
    })
    const room = await prisma.room.findUnique({
      where: { code: data.code },
      include: { members: { select: { id: true, name: true, userId: true } } },
    })
    if (!room) throw new Error("Not found")
    const isOwner = room.ownerUserId === userId
    const hasSeat = room.members.some((member) => member.userId === userId)
    if (!isOwner && !hasSeat) {
      throw new Error("Join this first, then invite people")
    }
    if (parseRoomKind(room.kind) === "DINNER") {
      assertHostDinnerEdit(room, userId)
    }

    const known = new Map(room.members.map((member) => [member.id, member]))
    const people = data.invites.filter((row) => known.has(row.memberId))
    if (people.length === 0) throw new Error("Pick someone in this room")

    await rememberContacts(
      userId,
      people.map((row) => ({
        name: known.get(row.memberId)?.name ?? "",
        email: row.email,
      }))
    )
    const outcomes = await inviteSeats({
      roomId: room.id,
      inviterUserId: userId,
      people,
    })
    return { outcomes }
  })

/** Open an email link signed in: take that seat. */
export const acceptInvite = createServerFn({ method: "POST" })
  .middleware([signedIn])
  .validator((data: unknown) => parseOrThrow(acceptInviteSchema, data))
  .handler(async ({ data }): Promise<{ code: string; memberId: string }> => {
    const userId = await getAuthUserId()
    if (!userId) throw new Error("Sign in to accept this invite")
    assertRateLimit(`accept:user:${userId}`, {
      limit: 30,
      windowMs: 60_000,
      label: "invite links",
    })
    return acceptInviteToken(data.token, userId)
  })
