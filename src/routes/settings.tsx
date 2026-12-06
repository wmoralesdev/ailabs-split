import { Link, createFileRoute, redirect } from "@tanstack/react-router"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { HugeiconsIcon } from "@hugeicons/react"
import { ArrowLeft01Icon } from "@hugeicons/core-free-icons"
import { toast } from "sonner"

import { AuthControls } from "@/components/auth-controls"
import { PageShell } from "@/components/page-shell"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { EMAIL_NOTIFICATIONS } from "@/lib/email-notifications"
import type { EmailNotificationId, EmailPrefs } from "@/lib/email-notifications"
import { useSignedInUserId } from "@/lib/use-auth-user"
import { getEmailSettings, saveEmailPrefs } from "@/server/email-prefs"
import type { EmailSettingsDto } from "@/server/email-prefs"

export const Route = createFileRoute("/settings")({
  beforeLoad: ({ context }) => {
    if (!context.userId) throw redirect({ to: "/" })
  },
  component: SettingsPage,
})

const GROUPS = Array.from(
  new Set(EMAIL_NOTIFICATIONS.map((entry) => entry.group))
)

type PrefsChange = {
  pausedAll?: boolean
  enabled?: Partial<Record<EmailNotificationId, boolean>>
}

function applyChange(prefs: EmailPrefs, change: PrefsChange): EmailPrefs {
  return {
    pausedAll: change.pausedAll ?? prefs.pausedAll,
    enabled: { ...prefs.enabled, ...change.enabled },
  }
}

function SettingsPage() {
  const queryClient = useQueryClient()
  const userId = useSignedInUserId()
  const settingsKey = ["email-settings", userId ?? "anon"] as const
  const query = useQuery({
    queryKey: settingsKey,
    queryFn: () => getEmailSettings(),
    enabled: Boolean(userId),
  })

  // Each toggle sends only what changed; the server merges it. The local
  // copy is updated right away and rolled back if the save fails.
  const save = useMutation({
    mutationFn: (change: PrefsChange) => saveEmailPrefs({ data: change }),
    onMutate: async (change) => {
      await queryClient.cancelQueries({ queryKey: settingsKey })
      const previous = queryClient.getQueryData<EmailSettingsDto>(settingsKey)
      if (previous) {
        queryClient.setQueryData<EmailSettingsDto>(settingsKey, {
          ...previous,
          prefs: applyChange(previous.prefs, change),
        })
      }
      return { previous }
    },
    onError: (err, _change, context) => {
      if (context?.previous) {
        queryClient.setQueryData(settingsKey, context.previous)
      }
      void queryClient.invalidateQueries({ queryKey: settingsKey })
      toast.error(err instanceof Error ? err.message : "Could not save")
    },
  })

  const settings = query.data
  const prefs = settings?.prefs

  function setPaused(pausedAll: boolean) {
    save.mutate({ pausedAll })
  }

  function setEnabled(id: EmailNotificationId, on: boolean) {
    save.mutate({ enabled: { [id]: on } })
  }

  return (
    <PageShell innerClassName="flex min-h-dvh flex-col pt-2 pb-10">
      <header className="flex h-11 items-center justify-between">
        <Link
          to="/"
          search={{ stay: true }}
          aria-label="Back"
          className="icon-hit -ml-2.5 size-11 text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <HugeiconsIcon icon={ArrowLeft01Icon} size={22} strokeWidth={2} />
        </Link>
        <AuthControls />
      </header>

      <h1 className="mt-3 font-display text-[34px] leading-tight font-bold tracking-tight">
        Emails
      </h1>
      <p className="mt-1 text-[15px] leading-snug text-muted-foreground">
        {settings?.address ? (
          <>
            Sent to <span className="text-foreground">{settings.address}</span>.
            Pick which ones you want.
          </>
        ) : (
          "Pick which emails Split sends you."
        )}
      </p>

      {query.isError ? (
        <p className="mt-8 text-center text-[15px] text-muted-foreground">
          Couldn't load your emails. Pull to refresh or try again later.
        </p>
      ) : !prefs ? (
        <div className="mt-6 flex flex-col gap-3">
          <Skeleton className="h-16 rounded-2xl" />
          <Skeleton className="h-40 rounded-2xl" />
          <Skeleton className="h-52 rounded-2xl" />
        </div>
      ) : (
        <>
          {settings.sending ? null : (
            <p className="mt-4 rounded-2xl bg-card px-4 py-3 text-[13px] text-muted-foreground">
              Email isn't set up on this server yet, so nothing goes out. Your
              choices are saved for when it is.
            </p>
          )}

          <div className="surface mt-5 px-4">
            <PrefRow
              id="email-pause-all"
              label="Pause all emails"
              description="Nothing from Split, invites included. Your rooms still show up when you sign in."
              checked={prefs.pausedAll}
              onCheckedChange={setPaused}
            />
          </div>

          {GROUPS.map((group) => (
            <section key={group} className="mt-6">
              <h2 className="px-1 text-[13px] font-medium text-muted-foreground">
                {group}
              </h2>
              <ul
                className="surface mt-2 px-4 transition-opacity data-[paused=true]:opacity-50"
                data-paused={prefs.pausedAll}
              >
                {EMAIL_NOTIFICATIONS.filter(
                  (entry) => entry.group === group
                ).map((entry) => (
                  <li
                    key={entry.id}
                    className="border-b border-border last:border-b-0"
                  >
                    <PrefRow
                      id={`email-${entry.id}`}
                      label={entry.label}
                      description={entry.description}
                      checked={prefs.enabled[entry.id]}
                      disabled={prefs.pausedAll}
                      onCheckedChange={(on) => setEnabled(entry.id, on)}
                    />
                  </li>
                ))}
              </ul>
            </section>
          ))}

          <p className="mt-6 px-1 text-[13px] leading-snug text-muted-foreground">
            You never get an email for something you did yourself.
          </p>
        </>
      )}
    </PageShell>
  )
}

function PrefRow({
  id,
  label,
  description,
  checked,
  disabled,
  onCheckedChange,
}: {
  id: string
  label: string
  description: string
  checked: boolean
  disabled?: boolean
  onCheckedChange: (checked: boolean) => void
}) {
  return (
    <div className="flex min-h-16 items-center gap-4 py-3">
      <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer">
        <span className="block text-[16px] font-medium">{label}</span>
        <span className="mt-0.5 block text-[13px] leading-snug text-muted-foreground">
          {description}
        </span>
      </label>
      <Switch
        id={id}
        checked={checked}
        disabled={disabled}
        onCheckedChange={(next) => onCheckedChange(next)}
      />
    </div>
  )
}
