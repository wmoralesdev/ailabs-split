import { create } from "zustand"
import { persist } from "zustand/middleware"

import type { CheckPayload } from "@/lib/dinner-split"
import type { AuthModalState } from "@/lib/auth-modal"
import type { BillDraft, BillDraftPerson } from "@/lib/bill-draft"
import { isBrowser, noopStorage } from "@/stores/safe-storage"

export const BILL_DRAFT_KEY = "split:bill-draft"

export type PendingTicket = {
  file: File
  /** The room still has its fallback name; the ticket's place should replace it. */
  nameFromTicket: boolean
}

type TabData = {
  authModal: AuthModalState
  billDraft: BillDraft | null
  pendingTickets: Record<string, PendingTicket>
}

type TabActions = {
  openAuthModal: (redirect: string) => void
  closeAuthModal: () => void
  saveBillDraft: (draft: BillDraft) => void
  clearBillDraft: () => void
  setPendingTicket: (code: string, ticket: PendingTicket) => void
  takePendingTicket: (code: string) => PendingTicket | null
}

export type TabStore = TabData & TabActions

const defaultAuthModal: AuthModalState = { open: false, redirect: "/" }

function parseBillDraft(parsed: unknown): BillDraft | null {
  if (typeof parsed !== "object" || parsed === null) return null
  const value = parsed as { [K in keyof BillDraft]?: unknown }
  if (
    typeof value.name !== "string" ||
    typeof value.currency !== "string" ||
    !Array.isArray(value.people) ||
    value.people.length === 0 ||
    typeof value.paidById !== "string" ||
    typeof value.payload !== "object" ||
    value.payload === null
  ) {
    return null
  }
  return {
    name: value.name,
    currency: value.currency,
    people: value.people as BillDraftPerson[],
    paidById: value.paidById,
    isPrecuenta: value.isPrecuenta === true,
    payload: value.payload as CheckPayload,
  }
}

function billDraftStorage() {
  if (!isBrowser()) return noopStorage
  return {
    getItem: (name: string) => {
      try {
        const raw = window.sessionStorage.getItem(name)
        if (!raw) return null
        const draft = parseBillDraft(JSON.parse(raw) as unknown)
        if (!draft) return null
        return { state: { billDraft: draft } }
      } catch {
        return null
      }
    },
    setItem: (
      name: string,
      value: { state: { billDraft: BillDraft | null } }
    ) => {
      try {
        const draft = value.state.billDraft
        if (!draft) {
          window.sessionStorage.removeItem(name)
          return
        }
        window.sessionStorage.setItem(name, JSON.stringify(draft))
      } catch {
        // Private mode or full storage: the draft just won't survive a refresh.
      }
    },
    removeItem: (name: string) => {
      try {
        window.sessionStorage.removeItem(name)
      } catch {
        // Nothing to clear.
      }
    },
  }
}

export const useTabStore = create<TabStore>()(
  persist<TabStore, [], [], Pick<TabStore, "billDraft">>(
    (set, get) => ({
      authModal: defaultAuthModal,
      billDraft: null,
      pendingTickets: {},

      openAuthModal: (redirect) => {
        if (!isBrowser()) return
        set({ authModal: { open: true, redirect } })
      },

      closeAuthModal: () => {
        if (!isBrowser()) return
        set({ authModal: { ...get().authModal, open: false } })
      },

      saveBillDraft: (draft) => {
        if (!isBrowser()) return
        set({ billDraft: draft })
      },

      clearBillDraft: () => {
        if (!isBrowser()) return
        set({ billDraft: null })
      },

      setPendingTicket: (code, ticket) => {
        if (!isBrowser()) return
        const key = code.toUpperCase()
        set({
          pendingTickets: { ...get().pendingTickets, [key]: ticket },
        })
      },

      takePendingTicket: (code) => {
        if (!isBrowser()) return null
        const key = code.toUpperCase()
        const tickets = get().pendingTickets
        if (!(key in tickets)) return null
        const ticket = tickets[key]
        const rest = { ...tickets }
        delete rest[key]
        set({ pendingTickets: rest })
        return ticket
      },
    }),
    {
      name: BILL_DRAFT_KEY,
      storage: billDraftStorage(),
      partialize: (state) => ({ billDraft: state.billDraft }),
      merge: (persisted, current) => {
        const record =
          persisted && typeof persisted === "object"
            ? (persisted as Record<string, unknown>)
            : null
        return {
          ...current,
          billDraft: parseBillDraft(record?.billDraft),
        }
      },
    }
  )
)

export function useBillDraft(): BillDraft | null {
  return useTabStore((state) => state.billDraft)
}

export function useHasPendingTicket(code: string): boolean {
  const key = code.toUpperCase()
  return useTabStore((state) => Boolean(state.pendingTickets[key]))
}
