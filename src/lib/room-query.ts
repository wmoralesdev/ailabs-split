import { queryOptions } from "@tanstack/react-query"

import { getRoomByCode } from "@/server/rooms"

export const roomKeys = {
  all: ["room"] as const,
  room: (code: string) => ["room", code.toUpperCase()] as const,
}

export function roomQueryOptions(code: string) {
  const normalized = code.toUpperCase()

  return queryOptions({
    queryKey: roomKeys.room(normalized),
    queryFn: async () => {
      return await getRoomByCode({ data: { code: normalized } })
    },
    staleTime: 15_000,
  })
}
