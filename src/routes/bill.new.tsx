import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  Navigate,
  createFileRoute,
  redirect,
  useBlocker,
  useNavigate,
} from "@tanstack/react-router"
import { useQueryClient } from "@tanstack/react-query"

import { CheckEditor } from "@/components/dinner/check-editor"
import type {
  CheckEditorDraft,
  CheckEditorDraftState,
} from "@/components/dinner/check-editor"
import type { LocalBillPeople } from "@/components/dinner/bill-people"
import { RoomShell } from "@/components/room-shell"
import { Skeleton } from "@/components/ui/skeleton"
import {
  DRAFT_CREATOR_ID,
  billDraftHasData,
  clearBillDraft,
  draftRoom,
  loadBillDraft,
  newDraftPersonId,
  saveBillDraft,
} from "@/lib/bill-draft"
import type { BillDraft, BillDraftPerson } from "@/lib/bill-draft"
import { markInstallEligible } from "@/lib/pwa-install"
import { staleHomeLists } from "@/lib/room-updates"
import { compressTicketNow, startPendingDinnerScan } from "@/lib/ticket-scan"
import { createBill } from "@/server/rooms"
import type { CreatedBillDto } from "@/server/rooms"

/** A bill typed by hand: nothing is created until the first save or scan. */
export const Route = createFileRoute("/bill/new")({
  // Signed out, /new shows the splash; a draft bill needs an account.
  beforeLoad: ({ context }) => {
    if (!context.userId) throw redirect({ to: "/new" })
  },
  component: NewBillPage,
})

function NewBillPage() {
  // sessionStorage only exists in the browser.
  const [draft, setDraft] = useState<BillDraft | null | undefined>(undefined)
  useEffect(() => {
    setDraft(loadBillDraft())
  }, [])

  if (draft === null) return <Navigate to="/" search={{ stay: true }} replace />

  return (
    <RoomShell>
      {draft ? (
        <DraftBillEditor initial={draft} />
      ) : (
        <main className="page-gutter mx-auto max-w-content pt-6">
          <Skeleton className="h-8 w-40" />
          <Skeleton className="mt-6 h-12 w-full" />
        </main>
      )}
    </RoomShell>
  )
}

function DraftBillEditor({ initial }: { initial: BillDraft }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [people, setPeople] = useState<BillDraftPerson[]>(initial.people)
  const [savedName, setSavedName] = useState(initial.name)
  const stateRef = useRef<CheckEditorDraftState>({
    name: initial.name,
    paidById: initial.paidById,
    isPrecuenta: initial.isPrecuenta,
    payload: initial.payload,
  })
  const peopleRef = useRef(people)
  peopleRef.current = people
  /** Set once the room exists, so leaving for it is never blocked. */
  const leaving = useRef(false)

  const persist = useCallback(() => {
    if (leaving.current) return
    const state = stateRef.current
    saveBillDraft({
      name: state.name,
      currency: initial.currency,
      people: peopleRef.current,
      paidById: state.paidById,
      isPrecuenta: state.isPrecuenta,
      payload: state.payload,
    })
  }, [initial.currency])

  useEffect(persist, [people, persist])

  const onChange = useCallback(
    (state: CheckEditorDraftState) => {
      // An emptied name falls back to the last one, like a saved bill's does.
      const name = state.name.trim() || stateRef.current.name
      stateRef.current = { ...state, name }
      setSavedName(name)
      persist()
    },
    [persist]
  )

  const hasData = () =>
    billDraftHasData({
      ...initial,
      people: peopleRef.current,
      payload: stateRef.current.payload,
    })

  useBlocker({
    shouldBlockFn: () => {
      if (leaving.current || !hasData()) return false
      const leave = window.confirm("Leave this bill? It isn't saved yet.")
      if (leave) clearBillDraft()
      return !leave
    },
    enableBeforeUnload: () => !leaving.current && hasData(),
  })

  const local = useMemo<LocalBillPeople>(
    () => ({
      add: ({ names, invites }) => {
        const emailByName = new Map(
          invites.map((row) => [row.name.trim().toLowerCase(), row.email])
        )
        setPeople((prev) => [
          ...prev,
          ...names.map((name) => ({
            id: newDraftPersonId(),
            name,
            email: emailByName.get(name.trim().toLowerCase()),
          })),
        ])
      },
      rename: (memberId, name) => {
        setPeople((prev) =>
          prev.map((person) =>
            person.id === memberId ? { ...person, name } : person
          )
        )
      },
      remove: (memberId) => {
        if (memberId === DRAFT_CREATOR_ID) return
        setPeople((prev) => prev.filter((person) => person.id !== memberId))
      },
    }),
    []
  )

  async function create(
    state: CheckEditorDraftState,
    withItems: boolean
  ): Promise<CreatedBillDto> {
    const current = peopleRef.current
    const created = await createBill({
      data: {
        name: state.name.trim() || initial.name,
        currency: initial.currency,
        people: current.map((person) => ({
          draftId: person.id,
          name: person.name,
        })),
        invites: current.flatMap((person) =>
          person.email ? [{ name: person.name, email: person.email }] : []
        ),
        paidByDraftId: state.paidById,
        isPrecuenta: state.isPrecuenta,
        ...(withItems ? { payload: state.payload } : {}),
      },
    })
    leaving.current = true
    clearBillDraft()
    staleHomeLists(queryClient)
    markInstallEligible()
    return created
  }

  const draft: CheckEditorDraft = {
    initial: stateRef.current,
    people: local,
    onChange,
    onSave: async (state) => {
      const { room } = await create(state, true)
      await navigate({ to: "/r/$code", params: { code: room.code } })
      return room.checks[0]?.status ?? "DRAFT"
    },
    onScan: async (file, state) => {
      const image = compressTicketNow(file)
      const { room } = await create(state, false)
      startPendingDinnerScan({
        code: room.code,
        image,
        // A name typed here wins over the one on the ticket.
        nameFromTicket: state.name.trim() === initial.name,
      })
      await navigate({ to: "/r/$code/check", params: { code: room.code } })
    },
  }

  const room = useMemo(
    () =>
      draftRoom({
        ...initial,
        name: savedName,
        people,
      }),
    [initial, savedName, people]
  )

  return (
    <CheckEditor
      room={room}
      selfMemberId={DRAFT_CREATOR_ID}
      check={null}
      draft={draft}
    />
  )
}
