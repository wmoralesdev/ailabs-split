import type { CheckDto } from "@/server/rooms"

/** The ticket behind a trip expense or house charge split item by item. */
export function itemizedCheckFor(
  room: { checks: readonly CheckDto[] },
  expenseId: string
): CheckDto | null {
  return room.checks.find((check) => check.expenseId === expenseId) ?? null
}
