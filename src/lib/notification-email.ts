import { renderEmail } from "@/lib/email-layout"
import type { EmailLayoutInput } from "@/lib/email-layout"

export type NotificationEmailInput = Omit<EmailLayoutInput, "footer"> & {
  /** Absolute link to the email settings pane. */
  settingsUrl: string
  /** Why this email arrived, e.g. "You get this because Payments is on." */
  reason: string
}

/** Same look as the invite email, plus a footer that links to the settings. */
export function buildNotificationEmail({
  settingsUrl,
  reason,
  ...rest
}: NotificationEmailInput): { subject: string; text: string; html: string } {
  return renderEmail({
    ...rest,
    footer: {
      text: reason,
      link: { label: "Change your emails", url: settingsUrl },
    },
  })
}
