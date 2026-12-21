import { emptyCheckPayload } from "@/lib/dinner-split"
import type { CheckPayload } from "@/lib/dinner-split"
import type { RoomDto } from "@/server/rooms"

/**
 * A bill started without a ticket. It stays on this device (sessionStorage,
 * so a refresh keeps it and closing the tab drops it) until the first save
 * or scan creates the real room.
 */
export type BillDraftPerson = {
  id: string
  name: string
  email?: string
}

export type BillDraft = {
  name: string
  currency: string
  /** The creator first. */
  people: BillDraftPerson[]
  paidById: string
  isPrecuenta: boolean
  payload: CheckPayload
}

const KEY = "split:bill-draft"

export const DRAFT_CREATOR_ID = "draft-me"

export function newDraftPersonId(): string {
  return `draft-${crypto.randomUUID()}`
}

export function startBillDraft(input: {
  name: string
  currency: string
  creatorName: string
}): BillDraft {
  const draft: BillDraft = {
    name: input.name,
    currency: input.currency,
    people: [{ id: DRAFT_CREATOR_ID, name: input.creatorName }],
    paidById: DRAFT_CREATOR_ID,
    isPrecuenta: false,
    payload: emptyCheckPayload(),
  }
  saveBillDraft(draft)
  return draft
}

export function loadBillDraft(): BillDraft | null {
  try {
    const raw = window.sessionStorage.getItem(KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as {
      [K in keyof BillDraft]?: unknown
    }
    if (
      typeof parsed.name !== "string" ||
      typeof parsed.currency !== "string" ||
      !Array.isArray(parsed.people) ||
      parsed.people.length === 0 ||
      typeof parsed.paidById !== "string" ||
      typeof parsed.payload !== "object" ||
      parsed.payload === null
    ) {
      return null
    }
    return {
      name: parsed.name,
      currency: parsed.currency,
      people: parsed.people as BillDraftPerson[],
      paidById: parsed.paidById,
      isPrecuenta: parsed.isPrecuenta === true,
      payload: parsed.payload as CheckPayload,
    }
  } catch {
    return null
  }
}

export function saveBillDraft(draft: BillDraft): void {
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify(draft))
  } catch {
    // Private mode or full storage: the draft just won't survive a refresh.
  }
}

export function clearBillDraft(): void {
  try {
    window.sessionStorage.removeItem(KEY)
  } catch {
    // Nothing to clear.
  }
}

/** Worth a "leave without saving?" prompt: items, or someone besides you. */
export function billDraftHasData(draft: BillDraft): boolean {
  return draft.payload.items.length > 0 || draft.people.length > 1
}

/** The editor reads a room; a draft is a room with no code yet. */
export function draftRoom(draft: BillDraft): RoomDto {
  return {
    id: "",
    code: "",
    name: draft.name,
    kind: "DINNER",
    owned: true,
    canEdit: true,
    currency: draft.currency,
    currencies: [draft.currency],
    fxRates: {},
    fxAdjustmentBps: 0,
    fxCalibrationSamples: [],
    createdAt: new Date(0).toISOString(),
    viewerSignedIn: false,
    members: draft.people.map((person) => ({
      id: person.id,
      name: person.name,
      pay: null,
      payLocked: false,
      mine: person.id === DRAFT_CREATOR_ID,
      linked: false,
      accountKey: null,
      invited: Boolean(person.email),
    })),
    expenses: [],
    settlements: [],
    checks: [],
  }
}
