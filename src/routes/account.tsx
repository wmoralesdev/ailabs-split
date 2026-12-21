import { useEffect, useState } from "react"
import { useClerk } from "@clerk/tanstack-react-start"
import { Link, createFileRoute, redirect } from "@tanstack/react-router"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { HugeiconsIcon } from "@hugeicons/react"
import type { IconSvgElement } from "@hugeicons/react"
import {
  ArrowRight01Icon,
  ArrowUpRight01Icon,
  ComputerIcon,
  Mail01Icon,
  Moon02Icon,
  Sun01Icon,
} from "@hugeicons/core-free-icons"

import { Avatar, useAccountProfile } from "@/components/account-avatar"
import { AppPage, AppShell } from "@/components/app-shell"
import { useTheme } from "@/components/theme-provider"
import type { Theme } from "@/components/theme-provider"
import { clerkUiEnabled } from "@/lib/clerk-ui"
import { displayNameQueryOptions, setCachedDisplayName } from "@/lib/home-query"
import { clearPersistedQueryClient } from "@/lib/query-persist"
import { cn } from "@/lib/utils"

export const Route = createFileRoute("/account")({
  beforeLoad: ({ context }) => {
    if (!context.userId) throw redirect({ to: "/" })
  },
  loader: async ({ context }) => {
    await context.queryClient.ensureQueryData({
      ...displayNameQueryOptions,
      revalidateIfStale: true,
    })
  },
  component: AccountPage,
})

const AILABS_URL = "https://ailabs.sv"

const THEMES: Array<{ value: Theme; label: string; icon: IconSvgElement }> = [
  { value: "light", label: "Light", icon: Sun01Icon },
  { value: "dark", label: "Dark", icon: Moon02Icon },
  { value: "system", label: "Auto", icon: ComputerIcon },
]

function AccountPage() {
  const queryClient = useQueryClient()
  const { data: displayName = "" } = useQuery(displayNameQueryOptions)
  const profile = useAccountProfile(displayName)
  const { theme, setTheme } = useTheme()

  useEffect(() => {
    if (!profile.name || profile.name === displayName) return
    setCachedDisplayName(queryClient, profile.name)
  }, [displayName, profile.name, queryClient])

  return (
    <AppShell>
      <AppPage>
        <h1 className="font-display text-[34px] leading-tight font-bold tracking-tight">
          You
        </h1>

        <section className="mt-5 flex items-center gap-4 rounded-3xl bg-card p-4">
          <Avatar
            name={profile.name}
            imageUrl={profile.imageUrl}
            className="size-14 text-lg"
          />
          <div className="min-w-0">
            <p className="truncate font-display text-[20px] leading-tight font-bold tracking-tight">
              {profile.name || "Signed in"}
            </p>
            {profile.email ? (
              <p className="mt-0.5 truncate text-[15px] text-muted-foreground">
                {profile.email}
              </p>
            ) : null}
          </div>
        </section>

        <section className="mt-8" aria-labelledby="settings-heading">
          <h2 id="settings-heading" className="group-label">
            Settings
          </h2>
          <ul className="group-list mt-1">
            <li>
              <Link to="/settings" className="group-row-hit w-full">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-foreground">
                  <HugeiconsIcon
                    icon={Mail01Icon}
                    size={18}
                    strokeWidth={1.8}
                  />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">Emails</span>
                  <span className="block text-[13px] text-muted-foreground">
                    Pick what Split sends you
                  </span>
                </span>
                <HugeiconsIcon
                  icon={ArrowRight01Icon}
                  size={16}
                  strokeWidth={2}
                  className="shrink-0 text-muted-foreground"
                />
              </Link>
            </li>
          </ul>
        </section>

        <section className="mt-8" aria-labelledby="theme-heading">
          <h2 id="theme-heading" className="group-label">
            Appearance
          </h2>
          <div
            role="radiogroup"
            aria-labelledby="theme-heading"
            className="mt-1 grid grid-cols-3 gap-1 rounded-2xl bg-card p-1"
          >
            {THEMES.map((option) => {
              const on = theme === option.value
              return (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setTheme(option.value)}
                  className={cn(
                    "flex h-12 items-center justify-center gap-2 rounded-xl text-[15px] font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    on
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground"
                  )}
                >
                  <HugeiconsIcon icon={option.icon} size={18} strokeWidth={2} />
                  {option.label}
                </button>
              )
            })}
          </div>
        </section>

        <section className="mt-8" aria-labelledby="about-heading">
          <h2 id="about-heading" className="group-label">
            About
          </h2>
          <ul className="group-list mt-1">
            <li>
              <a
                href={AILABS_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="group-row-hit w-full"
              >
                <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted">
                  <img
                    src="/brand/ailabs-iso-dark.svg"
                    alt=""
                    className="h-[18px] w-auto dark:hidden"
                  />
                  <img
                    src="/brand/ailabs-iso-light.svg"
                    alt=""
                    className="hidden h-[18px] w-auto dark:block"
                  />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">Made by Ai Labs</span>
                  <span className="block text-[13px] text-muted-foreground">
                    See what else we build at ailabs.sv
                  </span>
                </span>
                <HugeiconsIcon
                  icon={ArrowUpRight01Icon}
                  size={16}
                  strokeWidth={2}
                  className="shrink-0 text-muted-foreground"
                />
                <span className="sr-only">(opens in a new tab)</span>
              </a>
            </li>
          </ul>
        </section>

        {clerkUiEnabled() ? <SignOutButton /> : null}
      </AppPage>
    </AppShell>
  )
}

function SignOutButton() {
  const clerk = useClerk()
  const [pending, setPending] = useState(false)

  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => {
        setPending(true)
        clearPersistedQueryClient()
        void clerk.signOut({ redirectUrl: "/" })
      }}
      className="split-cta-tinted mt-8 w-full text-destructive"
    >
      {pending ? "Signing out…" : "Sign out"}
    </button>
  )
}
