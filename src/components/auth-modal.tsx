import { useEffect, useRef, useState } from "react"
import type { FormEvent } from "react"
import { useClerk, useSignIn, useSignUp } from "@clerk/tanstack-react-start"
import { isClerkAPIResponseError } from "@clerk/tanstack-react-start/errors"
import { HugeiconsIcon } from "@hugeicons/react"
import { ArrowLeft01Icon, GithubIcon } from "@hugeicons/core-free-icons"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import { Spinner } from "@/components/ui/spinner"
import { closeAuthModal, openAuthModal, useAuthModal } from "@/lib/auth-modal"
import { clerkUiEnabled } from "@/lib/clerk-ui"
import { useSignedInUserId } from "@/lib/use-auth-user"

/** `#auth` asks for the sheet on load (old `/sign-in` links land with it). */
export const AUTH_HASH = "#auth"

/** Where Google and GitHub come back to; the route finishes the session. */
export const SSO_CALLBACK_PATH = "/sign-in/sso-callback"

const CODE_LENGTH = 6

type Step =
  { name: "start" } | { name: "code"; email: string; flow: "signIn" | "signUp" }

type OAuthStrategy = "oauth_google" | "oauth_github"

function clearHash() {
  const { pathname, search } = window.location
  window.history.replaceState(window.history.state, "", `${pathname}${search}`)
}

/** Clerk's own sentence for the first problem, without its error-class prefix. */
function authErrorMessage(error: unknown, fallback: string): string {
  if (isClerkAPIResponseError(error)) {
    const first = error.errors.at(0)
    return first?.longMessage ?? first?.message ?? fallback
  }
  if (error && typeof error === "object") {
    const long = (error as { longMessage?: unknown }).longMessage
    if (typeof long === "string" && long) return long
  }
  return fallback
}

function errorCode(error: unknown): string | null {
  if (isClerkAPIResponseError(error)) return error.errors.at(0)?.code ?? null
  if (error && typeof error === "object") {
    const code = (error as { code?: unknown }).code
    if (typeof code === "string") return code
  }
  return null
}

/** Full page load so the server reads the new session cookie on the next route. */
function landOn(redirect: string, decorate?: (url: string) => string) {
  const target = decorate ? decorate(redirect) : redirect
  window.location.assign(target)
}

/**
 * Sign in or sign up over whatever screen is open: Google, GitHub, or a
 * six-digit code by email. New emails get an account in the same step.
 * Mounted once at the root; built on Clerk's hooks, not its widgets.
 */
export function AuthModal() {
  const userId = useSignedInUserId()
  const [ready, setReady] = useState(false)

  useEffect(() => {
    setReady(true)
    if (userId) return
    if (window.location.hash === AUTH_HASH) {
      clearHash()
      openAuthModal()
    }
  }, [userId])

  if (!ready || !clerkUiEnabled() || userId) return null
  return <AuthSheet />
}

function AuthSheet() {
  const { open, redirect } = useAuthModal()
  const [step, setStep] = useState<Step>({ name: "start" })

  // Each opening starts at the first step.
  useEffect(() => {
    if (open) setStep({ name: "start" })
  }, [open])

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) closeAuthModal()
      }}
    >
      <SheetContent
        side="bottom"
        className="pb-safe mx-auto max-h-[92dvh] w-full max-w-content gap-0 overflow-y-auto rounded-t-3xl px-5 pt-6 sm:mb-4 sm:rounded-3xl"
      >
        {step.name === "start" ? (
          <StartStep
            redirect={redirect}
            onCodeSent={(email, flow) => setStep({ name: "code", email, flow })}
          />
        ) : (
          <CodeStep
            email={step.email}
            flow={step.flow}
            redirect={redirect}
            onBack={() => setStep({ name: "start" })}
          />
        )}
      </SheetContent>
    </Sheet>
  )
}

function BrandMark() {
  return (
    <span className="mb-4 flex items-center gap-2" aria-hidden>
      <img
        src="/brand/ailabs-iso-dark.svg"
        alt=""
        width={278}
        height={324}
        className="h-7 w-auto dark:hidden"
        draggable={false}
      />
      <img
        src="/brand/ailabs-iso-light.svg"
        alt=""
        width={278}
        height={324}
        className="hidden h-7 w-auto dark:block"
        draggable={false}
      />
    </span>
  )
}

function StartStep({
  redirect,
  onCodeSent,
}: {
  redirect: string
  onCodeSent: (email: string, flow: "signIn" | "signUp") => void
}) {
  const clerk = useClerk()
  const { signIn } = useSignIn()
  const { signUp } = useSignUp()
  const [email, setEmail] = useState("")
  const [busy, setBusy] = useState<"email" | OAuthStrategy | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function withOAuth(strategy: OAuthStrategy) {
    if (busy || !clerk.loaded) return
    setBusy(strategy)
    setError(null)
    const { error: failed } = await signIn.sso({
      strategy,
      redirectUrl: redirect,
      redirectCallbackUrl: SSO_CALLBACK_PATH,
    })
    // On success the browser is already leaving for the provider.
    if (failed) {
      setError(authErrorMessage(failed, "Could not open that sign-in."))
      setBusy(null)
    }
  }

  async function withEmail(event: FormEvent) {
    event.preventDefault()
    const address = email.trim()
    if (busy || !clerk.loaded) return
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
      setError("Type the email you use, like ana@mail.com.")
      return
    }
    setBusy("email")
    setError(null)
    try {
      const created = await signIn.create({ identifier: address })
      if (!created.error) {
        const sent = await signIn.emailCode.sendCode()
        if (sent.error) throw sent.error
        onCodeSent(address, "signIn")
        return
      }
      if (errorCode(created.error) !== "form_identifier_not_found") {
        throw created.error
      }
      // No account with this email yet: make one with the same code step.
      const started = await signUp.create({ emailAddress: address })
      if (started.error) throw started.error
      const sent = await signUp.verifications.sendEmailCode()
      if (sent.error) throw sent.error
      onCodeSent(address, "signUp")
    } catch (err) {
      setError(authErrorMessage(err, "Could not send the code. Try again."))
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      <SheetHeader className="gap-1 p-0 text-left">
        <BrandMark />
        <SheetTitle className="font-display text-[26px] leading-tight font-bold tracking-tight">
          Sign in to Split
        </SheetTitle>
        <SheetDescription className="text-[15px] leading-snug text-muted-foreground">
          Keep your bills, trips and houses on every device. New here? This
          makes your account.
        </SheetDescription>
      </SheetHeader>

      <div className="mt-6 flex flex-col gap-2">
        <Button
          type="button"
          variant="outline"
          className="cta-lg"
          disabled={busy !== null}
          onClick={() => void withOAuth("oauth_google")}
        >
          {busy === "oauth_google" ? <Spinner /> : <GoogleMark />}
          Continue with Google
        </Button>
        <Button
          type="button"
          variant="outline"
          className="cta-lg"
          disabled={busy !== null}
          onClick={() => void withOAuth("oauth_github")}
        >
          {busy === "oauth_github" ? (
            <Spinner />
          ) : (
            <HugeiconsIcon icon={GithubIcon} size={18} strokeWidth={2} />
          )}
          Continue with GitHub
        </Button>
      </div>

      <div
        className="my-5 flex items-center gap-3 text-[13px] text-muted-foreground"
        aria-hidden
      >
        <span className="h-px flex-1 bg-border" />
        or
        <span className="h-px flex-1 bg-border" />
      </div>

      <form
        onSubmit={(event) => void withEmail(event)}
        className="flex flex-col gap-3"
      >
        <div className="flex flex-col gap-2">
          <Label htmlFor="auth-email">Email</Label>
          <Input
            id="auth-email"
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            enterKeyHint="go"
            placeholder="ana@mail.com"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "auth-error" : undefined}
          />
        </div>
        {error ? (
          <p
            id="auth-error"
            role="alert"
            className="text-[13px] text-destructive"
          >
            {error}
          </p>
        ) : null}
        <Button type="submit" className="cta-lg" disabled={busy !== null}>
          {busy === "email" ? "Sending code…" : "Email me a code"}
        </Button>
      </form>

      <p className="mt-4 text-center text-[13px] leading-snug text-muted-foreground">
        One account for Split and ailabs.sv.
      </p>
      {/* Clerk mounts bot protection here when the instance asks for it. */}
      <div id="clerk-captcha" className="empty:hidden" />
    </>
  )
}

function CodeStep({
  email,
  flow,
  redirect,
  onBack,
}: {
  email: string
  flow: "signIn" | "signUp"
  redirect: string
  onBack: () => void
}) {
  const { signIn } = useSignIn()
  const { signUp } = useSignUp()
  const [code, setCode] = useState("")
  const [busy, setBusy] = useState<"verify" | "resend" | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [resent, setResent] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  async function verify(value: string) {
    if (busy || value.length !== CODE_LENGTH) return
    setBusy("verify")
    setError(null)
    try {
      const navigate = ({
        decorateUrl,
      }: {
        decorateUrl: (url: string) => string
      }) => landOn(redirect, decorateUrl)
      if (flow === "signIn") {
        const checked = await signIn.emailCode.verifyCode({ code: value })
        if (checked.error) throw checked.error
        if (signIn.status !== "complete") {
          throw new Error(
            "This account needs another step. Finish signing in on ailabs.sv."
          )
        }
        const done = await signIn.finalize({ navigate })
        if (done.error) throw done.error
      } else {
        const checked = await signUp.verifications.verifyEmailCode({
          code: value,
        })
        if (checked.error) throw checked.error
        if (signUp.status !== "complete") {
          throw new Error(
            "Your account needs a detail we can't ask here. Finish on ailabs.sv."
          )
        }
        const done = await signUp.finalize({ navigate })
        if (done.error) throw done.error
      }
    } catch (err) {
      setError(
        err instanceof Error && !isClerkAPIResponseError(err)
          ? err.message
          : authErrorMessage(err, "That code didn't work. Try again.")
      )
      setCode("")
      setBusy(null)
      inputRef.current?.focus()
    }
  }

  async function resend() {
    if (busy) return
    setBusy("resend")
    setError(null)
    const sent =
      flow === "signIn"
        ? await signIn.emailCode.sendCode()
        : await signUp.verifications.sendEmailCode()
    setBusy(null)
    if (sent.error) {
      setError(authErrorMessage(sent.error, "Could not send a new code."))
      return
    }
    setResent(true)
  }

  return (
    <>
      <SheetHeader className="gap-1 p-0 text-left">
        <button
          type="button"
          onClick={onBack}
          aria-label="Use another email"
          className="icon-hit mb-2 -ml-2.5 size-11 text-foreground"
        >
          <HugeiconsIcon icon={ArrowLeft01Icon} size={22} strokeWidth={2} />
        </button>
        <SheetTitle className="font-display text-[26px] leading-tight font-bold tracking-tight">
          Check your email
        </SheetTitle>
        <SheetDescription className="text-[15px] leading-snug text-muted-foreground">
          We sent a {CODE_LENGTH}-digit code to{" "}
          <span className="font-medium text-foreground">{email}</span>.
        </SheetDescription>
      </SheetHeader>

      <form
        className="mt-6 flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault()
          void verify(code)
        }}
      >
        <Label htmlFor="auth-code" className="sr-only">
          Code
        </Label>
        <Input
          ref={inputRef}
          id="auth-code"
          inputMode="numeric"
          autoComplete="one-time-code"
          enterKeyHint="done"
          maxLength={CODE_LENGTH}
          placeholder={"0".repeat(CODE_LENGTH)}
          value={code}
          disabled={busy === "verify"}
          onChange={(event) => {
            const next = event.target.value
              .replace(/\D/g, "")
              .slice(0, CODE_LENGTH)
            setCode(next)
            if (next.length === CODE_LENGTH) void verify(next)
          }}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "auth-code-error" : undefined}
          className="h-16 rounded-2xl text-center font-display text-[30px] tracking-[0.4em] tabular-nums placeholder:text-muted-foreground/30"
        />
        {error ? (
          <p
            id="auth-code-error"
            role="alert"
            className="text-[13px] text-destructive"
          >
            {error}
          </p>
        ) : null}
        <Button
          type="submit"
          className="cta-lg"
          disabled={busy !== null || code.length !== CODE_LENGTH}
        >
          {busy === "verify" ? "Signing in…" : "Continue"}
        </Button>
      </form>

      <p className="mt-3 text-center text-[13px] text-muted-foreground">
        {resent ? "New code sent. " : "No email? Check spam, or "}
        <button
          type="button"
          className="text-action min-h-0 text-[13px]"
          disabled={busy !== null}
          onClick={() => void resend()}
        >
          {busy === "resend" ? "sending…" : "send a new code"}
        </button>
      </p>
    </>
  )
}

/** Google's four-color G; the brand asks for it in color. */
function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" className="size-[18px]" aria-hidden>
      <path
        fill="#FFC107"
        d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34.1 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"
      />
      <path
        fill="#FF3D00"
        d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34.1 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"
      />
      <path
        fill="#4CAF50"
        d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"
      />
      <path
        fill="#1976D2"
        d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"
      />
    </svg>
  )
}
