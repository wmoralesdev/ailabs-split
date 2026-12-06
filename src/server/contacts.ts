import { createServerFn } from "@tanstack/react-start"
import type { ZodType } from "zod"

import type { ContactDto } from "@/lib/contact-search"
import { prisma } from "@/lib/prisma"
import { assertRateLimit } from "@/lib/rate-limit"
import { deleteContactSchema, saveContactSchema } from "@/lib/schemas"
import { getAuthUserId } from "@/server/auth-user.server"

function parseOrThrow<T>(schema: ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data)
  if (!result.success) {
    throw new Error(result.error.issues[0]?.message ?? "Invalid input")
  }
  return result.data
}

async function requireUser(): Promise<string> {
  const userId = await getAuthUserId()
  if (!userId) throw new Error("Sign in to use contacts")
  return userId
}

function toDto(row: {
  id: string
  name: string
  email: string | null
  timesUsed: number
  lastUsedAt: Date
}): ContactDto {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    timesUsed: row.timesUsed,
    lastUsedAt: row.lastUsedAt.toISOString(),
  }
}

/** The signed-in person's own contacts. Empty when signed out. */
export const listContacts = createServerFn({ method: "GET" }).handler(
  async (): Promise<ContactDto[]> => {
    const userId = await getAuthUserId()
    if (!userId) return []
    const rows = await prisma.contact.findMany({
      where: { ownerUserId: userId },
      orderBy: [{ lastUsedAt: "desc" }],
      take: 500,
    })
    return rows.map(toDto)
  }
)

/** Add a contact by hand, or edit one. */
export const saveContact = createServerFn({ method: "POST" })
  .validator((data: unknown) => parseOrThrow(saveContactSchema, data))
  .handler(async ({ data }): Promise<ContactDto> => {
    const userId = await requireUser()
    assertRateLimit(`contacts:user:${userId}`, {
      limit: 60,
      windowMs: 60_000,
      label: "contact changes",
    })
    const name = data.name.trim()
    const email = data.email ?? null
    const key = email ?? `name:${name.toLowerCase()}`

    const clash = await prisma.contact.findUnique({
      where: { ownerUserId_key: { ownerUserId: userId, key } },
    })
    if (clash && clash.id !== data.id) {
      throw new Error(
        email
          ? "You already have a contact with that email"
          : "You already have a contact with that name"
      )
    }

    if (data.id) {
      const existing = await prisma.contact.findFirst({
        where: { id: data.id, ownerUserId: userId },
      })
      if (!existing) throw new Error("Contact not found")
      const row = await prisma.contact.update({
        where: { id: existing.id },
        data: { name, email, key },
      })
      return toDto(row)
    }

    const row = await prisma.contact.create({
      data: { ownerUserId: userId, name, email, key, timesUsed: 0 },
    })
    return toDto(row)
  })

export const deleteContact = createServerFn({ method: "POST" })
  .validator((data: unknown) => parseOrThrow(deleteContactSchema, data))
  .handler(async ({ data }): Promise<{ id: string }> => {
    const userId = await requireUser()
    await prisma.contact.deleteMany({
      where: { id: data.id, ownerUserId: userId },
    })
    return { id: data.id }
  })
