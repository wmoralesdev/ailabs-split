import { createServerFn } from "@tanstack/react-start"

import { getRoomByCodeSchema } from "@/lib/schemas"
import type { RoomKind } from "@/lib/room-kind"

function parseCode(data: unknown): { code: string } {
  const result = getRoomByCodeSchema.safeParse(data)
  if (!result.success) {
    throw new Error(result.error.issues[0]?.message ?? "Invalid input")
  }
  return { code: result.data.code }
}

export type RoomInvitePreview = { code: string; name: string; kind: RoomKind }

/**
 * The only room read open to someone signed out: enough for the invite
 * splash to say what they were invited to. No people, no money.
 */
export const getRoomInvitePreview = createServerFn({ method: "GET" })
  .validator(parseCode)
  .handler(async ({ data }): Promise<RoomInvitePreview | null> => {
    const [{ prisma }, { parseRoomKind }] = await Promise.all([
      import("@/lib/prisma"),
      import("@/lib/room-kind"),
    ])
    const room = await prisma.room.findUnique({
      where: { code: data.code },
      select: { code: true, name: true, kind: true },
    })
    if (!room) return null
    return { code: room.code, name: room.name, kind: parseRoomKind(room.kind) }
  })
