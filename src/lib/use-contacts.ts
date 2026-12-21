import { queryOptions, useQuery } from "@tanstack/react-query"

import type { ContactDto } from "@/lib/contact-search"
import { useSignedInUserId } from "@/lib/use-auth-user"
import { listContacts } from "@/server/contacts"
import { getInviteSettings } from "@/server/invites"

export const contactKeys = {
  all: ["contacts"] as const,
}

export const contactsQueryOptions = queryOptions({
  queryKey: contactKeys.all,
  queryFn: () => listContacts(),
  staleTime: 60_000,
})

/** The signed-in person's contacts query; disabled when signed out. */
export function useContactsQuery() {
  const userId = useSignedInUserId()
  return useQuery({
    ...contactsQueryOptions,
    enabled: Boolean(userId),
  })
}

/** The signed-in person's contacts; empty when signed out. */
export function useContacts(): ContactDto[] {
  return useContactsQuery().data ?? []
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
