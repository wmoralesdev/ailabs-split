import type { ReactNode } from "react"
import type { LinkProps } from "@tanstack/react-router"

import { AppFrame } from "@/components/app-frame"
import { AppBottomNav } from "@/components/bottom-nav"
import { SiteLogo } from "@/components/site-logo"
import { BackButton, TopBar } from "@/components/top-bar"

/**
 * A signed-in screen outside a room. Tabs (Home, Contacts, You) show the brand
 * on top and the tab bar below; screens pushed on top of a tab (New, Emails)
 * show a labeled back and no tab bar.
 */
export function AppShell({
  back,
  trailing,
  fab,
  children,
}: {
  back?: { label: string; link: LinkProps }
  /** Right side of the top bar, e.g. the account avatar on Home. */
  trailing?: ReactNode
  fab?: ReactNode
  children: ReactNode
}) {
  return (
    <AppFrame
      top={
        <TopBar
          leading={
            back ? (
              <BackButton label={back.label} link={back.link} />
            ) : (
              <SiteLogo className="text-[20px]" />
            )
          }
          trailing={trailing}
        />
      }
      nav={back ? undefined : <AppBottomNav />}
      fab={fab}
    >
      {children}
    </AppFrame>
  )
}

/** Page column under the top bar. */
export function AppPage({ children }: { children: ReactNode }) {
  return (
    <main className="page-gutter mx-auto w-full max-w-content pt-1">
      {children}
    </main>
  )
}
