import { cn } from "@/lib/utils"

/**
 * One person's balance as a bar from the zero line: purple to the right is
 * money coming in, orange to the left is money going out. Decorative: always
 * put the amount next to it.
 */
export function BalanceBar({
  cents,
  maxCents,
  centered,
}: {
  cents: number
  /** The largest balance in the list, which fills its side. */
  maxCents: number
  /** Zero in the middle. Leave off when everyone is on the same side. */
  centered: boolean
}) {
  const share = maxCents > 0 ? Math.abs(cents) / maxCents : 0
  const width = cents === 0 ? 0 : Math.max(2, share * (centered ? 50 : 100))
  const toLeft = centered && cents < 0
  return (
    <span aria-hidden className="relative h-3 min-w-0 flex-1">
      <span
        className={cn(
          "absolute -inset-y-2 w-px bg-border",
          centered ? "left-1/2" : "left-0"
        )}
      />
      <span
        className={cn(
          "absolute inset-y-0",
          toLeft
            ? "right-1/2 rounded-l-sm"
            : cn("rounded-r-sm", centered ? "left-1/2" : "left-0"),
          cents < 0 ? "bg-[#e8743b] dark:bg-[#ffb38a]" : "bg-primary"
        )}
        style={{ width: `${width}%` }}
      />
    </span>
  )
}
