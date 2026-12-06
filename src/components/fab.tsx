import { Link } from "@tanstack/react-router"
import type { LinkProps } from "@tanstack/react-router"
import { HugeiconsIcon } from "@hugeicons/react"
import { Add01Icon } from "@hugeicons/core-free-icons"

/**
 * The screen's one main action (New, Add expense), floating bottom-right
 * above the tab bar. Tabs only navigate; actions live here.
 */
export function Fab({ label, link }: { label: string; link: LinkProps }) {
  return (
    <Link
      {...link}
      className="fill-fab pointer-events-auto inline-flex h-14 items-center gap-2 rounded-full pr-6 pl-5 text-[15px] font-semibold shadow-lg shadow-primary/30 motion-safe:hover:-translate-y-0.5"
    >
      <HugeiconsIcon icon={Add01Icon} size={22} strokeWidth={2.2} />
      {label}
    </Link>
  )
}
