import { useEffect, useRef, useState } from "react"
import { useClerk } from "@clerk/tanstack-react-start"
import { Link, createFileRoute } from "@tanstack/react-router"

import { SiteLogo } from "@/components/site-logo"
import { Spinner } from "@/components/ui/spinner"
import { storedAuthRedirect } from "@/lib/auth-modal"
import { clerkUiEnabled } from "@/lib/clerk-ui"

/** Google and GitHub come back here; Clerk finishes the session, then we land. */
export const Route = createFileRoute("/sign-in_/sso-callback")({
  component: SsoCallbackPage,
})

function SsoCallbackPage() {
  return (
    <main className="page-gutter mx-auto flex min-h-dvh max-w-narrow flex-col items-center justify-center gap-6 text-center">
      <SiteLogo />
      {clerkUiEnabled() ? (
        <FinishSignIn />
      ) : (
        <p className="text-[15px] text-muted-foreground">Signing in…</p>
      )}
    </main>
  )
}

function FinishSignIn() {
  const clerk = useClerk()
  const started = useRef(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!clerk.loaded || started.current) return
    started.current = true
    const target = storedAuthRedirect() ?? "/"
    // A full load, so the server reads the new session on the landing route.
    const land = async (to: string) => {
      window.location.assign(to)
    }
    void clerk
      .handleRedirectCallback(
        {
          signInForceRedirectUrl: target,
          signUpForceRedirectUrl: target,
          signInUrl: `/sign-in?redirect=${encodeURIComponent(target)}`,
          signUpUrl: `/sign-in?redirect=${encodeURIComponent(target)}`,
          continueSignUpUrl: `/sign-in?redirect=${encodeURIComponent(target)}`,
        },
        land
      )
      .catch(() => setFailed(true))
  }, [clerk, clerk.loaded])

  if (failed) {
    return (
      <div className="flex flex-col items-center gap-2">
        <p className="text-[15px] text-muted-foreground">
          That sign-in didn&rsquo;t finish.
        </p>
        <Link to="/sign-in" className="split-cta">
          Try again
        </Link>
      </div>
    )
  }

  return (
    <p className="inline-flex items-center gap-2 text-[15px] text-muted-foreground">
      <Spinner />
      Signing you in…
    </p>
  )
}
