import { z } from "zod"

/**
 * Every email Split sends to someone with an account, and whether it is on
 * until they say otherwise. The settings pane, the save schema and the
 * server-side gate all read this list.
 */
export const EMAIL_NOTIFICATIONS = [
  {
    id: "invites",
    group: "People",
    label: "Invites",
    description: "Someone adds you to a trip, bill or house with your email.",
    defaultOn: true,
  },
  {
    id: "houseOwner",
    group: "People",
    label: "House handed to you",
    description: "Someone makes you the owner of a house.",
    defaultOn: true,
  },
  {
    id: "billReady",
    group: "Money",
    label: "Bill ready",
    description: "The host confirms a bill you're on, with your part.",
    defaultOn: true,
  },
  {
    id: "payments",
    group: "Money",
    label: "Payments",
    description: "Someone records a payment to you or from you.",
    defaultOn: true,
  },
  {
    id: "newExpenses",
    group: "Money",
    label: "New expenses",
    description:
      "Someone adds a trip expense or house charge with a part on you. One email each.",
    defaultOn: false,
  },
] as const

export type EmailNotificationId = (typeof EMAIL_NOTIFICATIONS)[number]["id"]

export type EmailPrefs = {
  /** Stops every email below, invites included. */
  pausedAll: boolean
  enabled: Record<EmailNotificationId, boolean>
}

export const EMAIL_NOTIFICATION_IDS = EMAIL_NOTIFICATIONS.map(
  (entry) => entry.id
) as [EmailNotificationId, ...EmailNotificationId[]]

export function defaultEmailPrefs(): EmailPrefs {
  return {
    pausedAll: false,
    enabled: Object.fromEntries(
      EMAIL_NOTIFICATIONS.map((entry) => [entry.id, entry.defaultOn])
    ) as Record<EmailNotificationId, boolean>,
  }
}

/** Stored choices over the defaults. Unknown or missing keys fall back. */
export function resolveEmailPrefs(
  stored: {
    pausedAll: boolean
    settings: unknown
  } | null
): EmailPrefs {
  const prefs = defaultEmailPrefs()
  if (!stored) return prefs
  prefs.pausedAll = stored.pausedAll
  const settings =
    stored.settings && typeof stored.settings === "object"
      ? (stored.settings as Record<string, unknown>)
      : {}
  for (const id of EMAIL_NOTIFICATION_IDS) {
    const value = settings[id]
    if (typeof value === "boolean") prefs.enabled[id] = value
  }
  return prefs
}

export function emailAllowed(
  prefs: EmailPrefs,
  id: EmailNotificationId
): boolean {
  return !prefs.pausedAll && prefs.enabled[id]
}

/** One change at a time; the server merges it into what is stored. */
export const saveEmailPrefsSchema = z.object({
  pausedAll: z.boolean().optional(),
  enabled: z
    .partialRecord(z.enum(EMAIL_NOTIFICATION_IDS), z.boolean())
    .optional(),
})
