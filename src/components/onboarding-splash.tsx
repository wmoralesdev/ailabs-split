import { useCallback, useEffect, useRef, useState } from "react"
import type { ReactNode } from "react"
import { HugeiconsIcon } from "@hugeicons/react"
import type { IconSvgElement } from "@hugeicons/react"
import {
  Airplane01Icon,
  Home01Icon,
  Mail01Icon,
  Restaurant01Icon,
} from "@hugeicons/core-free-icons"

import { PageShell } from "@/components/page-shell"
import { SiteLogo } from "@/components/site-logo"
import { ThemeToggle } from "@/components/theme-toggle"
import { openAuthModal } from "@/lib/auth-modal"
import { rememberKind } from "@/lib/landing-prefs"
import { parseRoomKind, roomKindNoun } from "@/lib/room-kind"
import type { RoomKind } from "@/lib/room-kind"
import { cn } from "@/lib/utils"

/** Time each story stays up before the next one. */
const SLIDE_MS = 5000
/** A press shorter than this is a tap; longer is a hold that pauses. */
const TAP_MS = 300

type Slide = {
  id: string
  /** The room kind the CTA opens on; the email story has none. */
  kind: RoomKind | null
  label: string
  icon: IconSvgElement
  title: string
  body: string
  preview: ReactNode
}

const SLIDES: Slide[] = [
  {
    id: "bill",
    kind: "DINNER",
    label: "Bill",
    icon: Restaurant01Icon,
    title: "Scan the ticket. Tap who had what.",
    body: "Everyone sees what they owe before the check comes back.",
    preview: <BillPreview />,
  },
  {
    id: "trip",
    kind: "TRIP",
    label: "Trip",
    icon: Airplane01Icon,
    title: "One code for the whole trip.",
    body: "Friends join with the code, log what they paid, and settle once at the end.",
    preview: <TripPreview />,
  },
  {
    id: "house",
    kind: "HOUSEHOLD",
    label: "House",
    icon: Home01Icon,
    title: "Rent, groceries and the rest.",
    body: "A running balance with the people you live with, month after month.",
    preview: <HousePreview />,
  },
  {
    id: "invite",
    kind: null,
    label: "Invites",
    icon: Mail01Icon,
    title: "Invites land in their inbox.",
    body: "Add an email and they get a summary of what they owe. Next time, they're one tap away.",
    preview: <InvitePreview />,
  },
]

export type SplashInvite = {
  code: string
  name: string
  kind?: RoomKind | string
}

type OnboardingSplashProps = {
  /** Opened from an invite link: auth returns to that room. */
  invite?: SplashInvite
  /** Where auth returns from the home screen (defaults to the landing). */
  redirect?: string
}

/**
 * Everything needs an account, so the splash only leads into auth. The
 * stories work like Instagram's: tap the right side for the next one, the
 * left side for the one before, hold to pause, swipe, or use the arrow keys.
 */
export function OnboardingSplash({ invite, redirect }: OnboardingSplashProps) {
  const inviteKind = invite ? parseRoomKind(invite.kind ?? "TRIP") : null
  const initial = Math.max(
    0,
    SLIDES.findIndex((slide) => slide.kind === inviteKind)
  )

  const storyRef = useRef<HTMLDivElement>(null)
  const [index, setIndex] = useState(initial)
  /** Held down (finger or mouse) or the tab is in the background. */
  const [held, setHeld] = useState(false)
  const [hidden, setHidden] = useState(false)
  const pressRef = useRef<{
    id: number
    x: number
    y: number
    at: number
  } | null>(null)
  const reducedMotion = usePrefersReducedMotion()
  const paused = held || hidden

  const goTo = useCallback((next: number) => {
    setIndex(((next % SLIDES.length) + SLIDES.length) % SLIDES.length)
  }, [])
  const next = useCallback(() => {
    setIndex((current) => (current + 1) % SLIDES.length)
  }, [])
  const prev = useCallback(() => {
    setIndex((current) => Math.max(0, current - 1))
  }, [])

  useEffect(() => {
    const sync = () => setHidden(document.hidden)
    document.addEventListener("visibilitychange", sync)
    return () => document.removeEventListener("visibilitychange", sync)
  }, [])

  // Arrow keys work anywhere on the page, not only with focus in the carousel.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.defaultPrevented || event.metaKey || event.altKey) return
      const target = event.target as HTMLElement | null
      if (
        target?.closest(
          "input, textarea, select, [contenteditable], [role=dialog]"
        )
      ) {
        return
      }
      if (event.key === "ArrowRight") {
        event.preventDefault()
        next()
      } else if (event.key === "ArrowLeft") {
        event.preventDefault()
        prev()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [next, prev])

  // Trackpad and horizontal wheel: one story per flick. Native listener so it
  // can stop the browser's swipe-to-go-back.
  useEffect(() => {
    const story = storyRef.current
    if (!story) return
    let accumulated = 0
    let lockedUntil = 0
    function onWheel(event: WheelEvent) {
      if (Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return
      event.preventDefault()
      const now = performance.now()
      if (now < lockedUntil) return
      accumulated += event.deltaX
      if (Math.abs(accumulated) < 40) return
      if (accumulated > 0) next()
      else prev()
      accumulated = 0
      lockedUntil = now + 650
    }
    story.addEventListener("wheel", onWheel, { passive: false })
    return () => story.removeEventListener("wheel", onWheel)
  }, [next, prev])

  function onPointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (event.pointerType === "mouse" && event.button !== 0) return
    pressRef.current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      at: performance.now(),
    }
    setHeld(true)
  }

  function onPointerUp(event: React.PointerEvent<HTMLDivElement>) {
    const press = pressRef.current
    pressRef.current = null
    setHeld(false)
    if (!press || press.id !== event.pointerId) return
    const dx = event.clientX - press.x
    const dy = event.clientY - press.y
    // A horizontal swipe moves one story.
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) {
      if (dx < 0) next()
      else prev()
      return
    }
    // A hold only pauses; a short tap with little movement navigates.
    if (performance.now() - press.at > TAP_MS) return
    if (Math.abs(dx) > 10 || Math.abs(dy) > 10) return
    const rect = event.currentTarget.getBoundingClientRect()
    if (event.clientX - rect.left < rect.width / 3) prev()
    else next()
  }

  function onPointerCancel() {
    pressRef.current = null
    setHeld(false)
  }

  const slide = SLIDES[index]
  const noun = inviteKind ? roomKindNoun(inviteKind) : null
  const authRedirect = invite
    ? `/r/${invite.code}`
    : (redirect ??
      (slide.kind === "HOUSEHOLD"
        ? "/new?kind=house"
        : slide.kind
          ? "/new"
          : "/?stay=true"))

  /** One combined sign-in-or-up modal; the landing opens on this kind. */
  function startAuth() {
    if (slide.kind) rememberKind(slide.kind)
    openAuthModal({ redirect: authRedirect })
  }

  return (
    <PageShell
      width="narrow"
      className="overflow-hidden"
      innerClassName="flex h-[calc(100dvh-var(--site-notice-height,0px))] min-h-[34rem] flex-col pt-2"
    >
      <header className="flex h-11 items-center justify-between">
        <SiteLogo />
        <ThemeToggle />
      </header>

      {invite ? (
        <p
          data-enter
          className="animate-rise mt-4 self-start rounded-full bg-accent px-3.5 py-1.5 text-[13px] font-medium text-accent-foreground"
        >
          You&rsquo;re invited to{" "}
          <span className="font-semibold">{invite.name}</span>
        </p>
      ) : null}

      <section
        aria-roledescription="carousel"
        aria-label="What Split does"
        className="mt-2 flex min-h-0 flex-1 flex-col"
      >
        <div className="flex gap-1.5" role="tablist" aria-label="Stories">
          {SLIDES.map((item, i) => {
            const active = i === index
            const animate = active && !reducedMotion
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                aria-label={`Show ${item.label}`}
                onClick={() => goTo(i)}
                className="flex h-11 flex-1 items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="relative h-1 w-full overflow-hidden rounded-full bg-foreground/12">
                  <span
                    // A new key restarts the bar every time this story opens.
                    key={animate ? `play-${index}` : "still"}
                    className={cn(
                      "absolute inset-y-0 left-0 w-full rounded-full bg-foreground",
                      i > index && "opacity-0",
                      animate && "splash-progress"
                    )}
                    style={
                      animate
                        ? {
                            animationDuration: `${SLIDE_MS}ms`,
                            animationPlayState: paused ? "paused" : "running",
                          }
                        : undefined
                    }
                    onAnimationEnd={animate ? next : undefined}
                  />
                </span>
              </button>
            )
          })}
        </div>

        <div
          ref={storyRef}
          onPointerDown={onPointerDown}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerCancel}
          onPointerLeave={(event) => {
            if (event.pointerType === "mouse") onPointerCancel()
          }}
          onContextMenu={(event) => event.preventDefault()}
          className="-mx-(--space-gutter) flex min-h-0 flex-1 cursor-pointer touch-pan-y flex-col overflow-hidden overscroll-x-contain px-(--space-gutter) select-none [-webkit-touch-callout:none]"
        >
          <article
            key={slide.id}
            role="tabpanel"
            aria-roledescription="slide"
            aria-live="polite"
            aria-label={`${index + 1} of ${SLIDES.length}: ${slide.label}`}
            className="splash-story flex min-h-0 flex-1 flex-col"
          >
            {/* Sized container: the preview card scales to the room it gets. */}
            <div className="[container-type:size] flex min-h-0 flex-1 items-center justify-center overflow-hidden py-3">
              {slide.preview}
            </div>
            <div className="pb-2">
              <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground">
                <HugeiconsIcon icon={slide.icon} size={16} strokeWidth={1.8} />
                {slide.label}
              </span>
              <h2 className="mt-1.5 font-display text-[26px] leading-[1.1] font-bold tracking-tight text-balance text-foreground">
                {slide.title}
              </h2>
              <p className="mt-2 text-[15px] leading-snug text-pretty text-muted-foreground">
                {slide.body}
              </p>
            </div>
          </article>
        </div>
      </section>

      <div className="pb-safe flex shrink-0 flex-col gap-2 pt-3 pb-4">
        <button
          type="button"
          onClick={startAuth}
          className="split-cta cta-lg w-full"
        >
          {invite ? `Sign in to join the ${noun}` : "Create an account"}
        </button>
        <p className="text-center text-[14px] text-muted-foreground">
          {invite ? "New to Split?" : "Already have one?"}{" "}
          <button
            type="button"
            onClick={startAuth}
            className="text-action inline-flex h-11 items-center font-semibold"
          >
            {invite ? "Create an account" : "Sign in"}
          </button>
        </p>
      </div>
    </PageShell>
  )
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false)
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)")
    const sync = () => setReduced(query.matches)
    sync()
    query.addEventListener("change", sync)
    return () => query.removeEventListener("change", sync)
  }, [])
  return reduced
}

/* ── Live previews: the real thing each mode shows, drawn in app styles. ── */

function PreviewCard({ children }: { children: ReactNode }) {
  return (
    <div
      aria-hidden
      className="splash-preview w-full max-w-[22rem] origin-center rounded-3xl bg-card p-4 shadow-[0_24px_60px_-28px_var(--shadow-color-strong)] ring-1 ring-foreground/8"
    >
      {children}
    </div>
  )
}

function Avatar({ name, tone }: { name: string; tone: number }) {
  const tones = [
    "bg-primary text-primary-foreground",
    "bg-foreground text-background",
    "bg-muted text-foreground",
  ]
  return (
    <span
      className={cn(
        "inline-flex size-6 items-center justify-center rounded-full text-[11px] font-semibold ring-2 ring-card",
        tones[tone % tones.length]
      )}
    >
      {name[0]}
    </span>
  )
}

function Row({
  left,
  right,
  sub,
}: {
  left: ReactNode
  right: ReactNode
  sub?: ReactNode
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-1.5">
      <div className="min-w-0">
        <p className="truncate text-[14px] font-medium text-foreground">
          {left}
        </p>
        {sub ? (
          <div className="mt-1 flex items-center gap-1.5 text-[12px] text-muted-foreground">
            {sub}
          </div>
        ) : null}
      </div>
      <p className="shrink-0 text-[14px] font-semibold text-foreground tabular-nums">
        {right}
      </p>
    </div>
  )
}

function BillPreview() {
  return (
    <PreviewCard>
      <div className="flex items-baseline justify-between">
        <p className="font-display text-[15px] font-bold">Friday dinner</p>
        <p className="text-[12px] text-muted-foreground">4 people</p>
      </div>
      <div className="mt-2 divide-y divide-border/60">
        <Row
          left="Lasagna"
          right="$14.50"
          sub={
            <>
              <Avatar name="Ana" tone={0} /> Ana
            </>
          }
        />
        <Row
          left="Margherita pizza"
          right="$12.00"
          sub={
            <>
              <span className="flex -space-x-1.5">
                <Avatar name="Leo" tone={1} />
                <Avatar name="Sofi" tone={2} />
              </span>
              Leo, Sofi
            </>
          }
        />
        <Row
          left="Lemonade ×3"
          right="$7.50"
          sub={
            <span className="rounded-full bg-accent px-2 py-0.5 font-medium text-primary">
              Everyone
            </span>
          }
        />
      </div>
      <div className="mt-3 flex items-center justify-between rounded-2xl bg-muted px-3 py-2.5">
        <span className="text-[13px] text-muted-foreground">You owe</span>
        <span className="font-display text-[17px] font-bold tabular-nums">
          $16.38
        </span>
      </div>
    </PreviewCard>
  )
}

function TripPreview() {
  return (
    <PreviewCard>
      <div className="flex items-center justify-between">
        <p className="font-display text-[15px] font-bold">Beach weekend</p>
        <span className="rounded-full bg-foreground px-2.5 py-1 font-mono text-[12px] font-semibold tracking-widest text-background">
          BEACH7
        </span>
      </div>
      <div className="mt-2 divide-y divide-border/60">
        <Row
          left="Cabin, 2 nights"
          right="$420.00"
          sub={
            <>
              <Avatar name="Ana" tone={0} /> Ana paid
            </>
          }
        />
        <Row
          left="Gas"
          right="$60.00"
          sub={
            <>
              <Avatar name="Leo" tone={1} /> Leo paid
            </>
          }
        />
      </div>
      <div className="mt-3 flex items-center gap-2 rounded-2xl bg-muted px-3 py-2.5 text-[13px]">
        <Avatar name="Sofi" tone={2} />
        <span className="text-muted-foreground">Sofi pays Ana</span>
        <span className="ml-auto font-display text-[17px] font-bold tabular-nums">
          $160.00
        </span>
      </div>
    </PreviewCard>
  )
}

function HousePreview() {
  return (
    <PreviewCard>
      <div className="flex items-baseline justify-between">
        <p className="font-display text-[15px] font-bold">Casa Escalón</p>
        <p className="text-[12px] text-muted-foreground">November</p>
      </div>
      <div className="mt-2 divide-y divide-border/60">
        <Row
          left="Rent"
          right="$1,200.00"
          sub={<span>Split 3 ways · due on the 1st</span>}
        />
        <Row
          left="Groceries"
          right="$186.40"
          sub={
            <>
              <Avatar name="Leo" tone={1} /> Leo paid
            </>
          }
        />
        <Row left="Internet" right="$45.00" sub={<span>Every month</span>} />
      </div>
      <div className="mt-3 rounded-2xl bg-muted px-3 py-2.5">
        <div className="flex items-center justify-between text-[13px]">
          <span className="text-muted-foreground">You&rsquo;re owed</span>
          <span className="font-display text-[17px] font-bold tabular-nums">
            $84.20
          </span>
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-foreground/10">
          <div className="h-full w-2/3 rounded-full bg-primary" />
        </div>
      </div>
    </PreviewCard>
  )
}

function InvitePreview() {
  return (
    <PreviewCard>
      <div className="flex items-center gap-2.5">
        <span className="inline-flex size-8 items-center justify-center rounded-full bg-primary text-primary-foreground">
          <HugeiconsIcon icon={Mail01Icon} size={16} strokeWidth={2} />
        </span>
        <div className="min-w-0">
          <p className="truncate text-[13px] font-semibold text-foreground">
            Split
          </p>
          <p className="truncate text-[12px] text-muted-foreground">
            to sofi@email.com
          </p>
        </div>
        <span className="ml-auto text-[12px] text-muted-foreground">now</span>
      </div>
      <p className="mt-3 font-display text-[15px] font-bold">
        Ana added you to Beach weekend
      </p>
      <div className="mt-1 divide-y divide-border/60">
        <Row left="Cabin, 2 nights" right="$420.00" />
        <Row left="Gas" right="$60.00" />
      </div>
      <div className="mt-2 flex items-center justify-between rounded-2xl bg-muted px-3 py-2.5">
        <span className="text-[13px] text-muted-foreground">
          Your part so far
        </span>
        <span className="font-display text-[17px] font-bold tabular-nums">
          $160.00
        </span>
      </div>
      <div className="mt-3 flex h-9 items-center justify-center rounded-full bg-primary text-[13px] font-semibold text-primary-foreground">
        Open the trip
      </div>
    </PreviewCard>
  )
}
