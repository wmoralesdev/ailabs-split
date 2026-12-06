import { useQuery } from "@tanstack/react-query"

import type { ContactDto } from "@/lib/contact-search"
import { useSignedInUserId } from "@/lib/use-auth-user"
import { listContacts } from "@/server/contacts"
import { getInviteSettings } from "@/server/invites"

export const contactKeys = {
  all: ["contacts"] as const,
}

/** The signed-in person's contacts; empty when signed out. */
export function useContacts(): ContactDto[] {
  const userId = useSignedInUserId()
  const query = useQuery({
    queryKey: [...contactKeys.all, userId ?? "anon"],
    queryFn: () => listContacts(),
    enabled: Boolean(userId),
    staleTime: 60_000,
  })
  return query.data ?? []
}

/** Email fields show only when signed in and the server can send. */
export function useEmailInvites(): boolean {
  const userId = useSignedInUserId()
  const query = useQuery({
    queryKey: ["invite-settings"],
    queryFn: () => getInviteSettings(),
    enabled: Boolean(userId),
    staleTime: Infinity,
  })
  return Boolean(userId && query.data?.email)
}
