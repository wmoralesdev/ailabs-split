import { cn } from "@/lib/utils"

/**
 * Split's "S doble" mark: two equal arcs, rotated 180°, that never touch.
 * Same geometry as public/brand/split-icon.svg, cropped to the glyph.
 * Inks follow the theme: primary (purple) on top, foreground (ink) below.
 */
export function SplitMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="300 184 424 656"
      aria-hidden="true"
      className={cn("h-[1.3em] w-auto shrink-0", className)}
      fill="none"
      strokeWidth={112}
      strokeLinecap="round"
    >
      <path
        d="M615.3 318.5 A136 136 0 1 0 424 493.8"
        className="stroke-primary"
      />
      <path
        d="M600 530.2 A136 136 0 1 1 408.7 705.5"
        className="stroke-foreground"
      />
    </svg>
  )
}

/** Split lockup: the mark plus the live wordmark. */
export function SiteLogo({ className }: { className?: string }) {
  return (
    <span
      role="img"
      aria-label="Split"
      className={cn(
        "inline-flex shrink-0 items-center gap-[0.4em] text-[17px]",
        className
      )}
    >
      <SplitMark />
      <span
        aria-hidden="true"
        className="font-display leading-none font-bold tracking-tight text-foreground"
      >
        Split
      </span>
    </span>
  )
}
