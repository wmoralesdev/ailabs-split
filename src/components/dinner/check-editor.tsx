import { useEffect, useMemo, useRef, useState } from "react"
import { useNavigate } from "@tanstack/react-router"
import {
  onlineManager,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query"
import { toast } from "sonner"

import { BillPeople } from "@/components/dinner/bill-people"
import type { LocalBillPeople } from "@/components/dinner/bill-people"
import { DinnerNameField } from "@/components/dinner/dinner-name"
import { OcrReview } from "@/components/dinner/ocr-review"
import { TicketItemsEditor } from "@/components/dinner/ticket-items-editor"
import { TicketPhotoPicker } from "@/components/ticket-photo-picker"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { ocrSeedsBillName, tidyPlaceName } from "@/lib/dinner-labels"
import { dinnerCanEdit } from "@/lib/dinner-bill"
import {
  computeDinnerSplit,
  emptyCheckPayload,
  payableBillItems,
} from "@/lib/dinner-split"
import type { CheckPayload } from "@/lib/dinner-split"
import { compressImageForOcr } from "@/lib/compress-image"
import { runClientTicketOcr } from "@/lib/ocr-log"
import { useOnlineStatus } from "@/lib/online-status"
import { useRequireSignIn } from "@/lib/use-auth-user"
import { hasPendingTicket, takePendingTicket } from "@/lib/pending-ticket"
import { checkPayloadFromOcr } from "@/lib/receipt-ocr"
import type { OcrDraft } from "@/lib/receipt-ocr"
import { hasPendingScan, takePendingScan } from "@/lib/ticket-scan"
import { applyRoom, refreshRoom } from "@/lib/room-updates"
import { formatMoney } from "@/lib/settle"
import { scanReceipt } from "@/server/ocr"
import { confirmCheck, upsertCheck } from "@/server/checks"
import { renameRoom } from "@/server/rooms"
import type { CheckDto, RoomDto } from "@/server/rooms"

type Phase = "review" | "assign"

/** What a bill not saved yet keeps between edits. */
export type CheckEditorDraftState = {
  name: string
  paidById: string
  isPrecuenta: boolean
  payload: CheckPayload
}

/**
 * A bill with no room yet. The editor works the same; people stay on the
 * device and the first save or scan creates the room.
 */
export type CheckEditorDraft = {
  initial: CheckEditorDraftState
  people: LocalBillPeople
  onChange: (state: CheckEditorDraftState) => void
  /** Creates the room and the ticket, then leaves the editor. */
  onSave: (state: CheckEditorDraftState) => Promise<CheckDto["status"]>
  /** Creates the room and hands the photo over to it. */
  onScan: (file: File, state: CheckEditorDraftState) => Promise<void>
}

export function CheckEditor({
  room,
  selfMemberId,
  check,
  draft,
}: {
  room: RoomDto
  selfMemberId: string
  check: CheckDto | null
  draft?: CheckEditorDraft
}) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const isOnline = useOnlineStatus()
  const requireSignIn = useRequireSignIn()
  const readOnly = !dinnerCanEdit(room)

  const [checkId, setCheckId] = useState<string | null>(check?.id ?? null)
  const [billName, setBillName] = useState(draft?.initial.name ?? room.name)
  const savedNameRef = useRef(room.name)
  const [isPrecuenta, setIsPrecuenta] = useState(
    draft?.initial.isPrecuenta ?? check?.isPrecuenta ?? false
  )
  const [paidById, setPaidById] = useState(
    draft?.initial.paidById ??
      check?.paidById ??
      (room.members.some((member) => member.id === selfMemberId)
        ? selfMemberId
        : (room.members[0]?.id ?? ""))
  )
  const [payload, setPayload] = useState<CheckPayload>(() => {
    const source =
      draft?.initial.payload ?? check?.payload ?? emptyCheckPayload()
    return { ...source, items: payableBillItems(source.items) }
  })
  const draftState: CheckEditorDraftState = {
    name: billName,
    paidById,
    isPrecuenta,
    payload,
  }
  const onDraftChange = draft?.onChange
  useEffect(() => {
    onDraftChange?.({ name: billName, paidById, isPrecuenta, payload })
  }, [onDraftChange, billName, paidById, isPrecuenta, payload])
  const [phase, setPhase] = useState<Phase>("assign")
  const [ocrPending, setOcrPending] = useState(
    () =>
      !draft &&
      !check &&
      (hasPendingScan(room.code) || hasPendingTicket(room.code))
  )
  const split = useMemo(
    () =>
      computeDinnerSplit({
        items: payload.items,
        adjustments: payload.adjustments,
        tip: payload.tip,
        notedTotalCents: payload.notedTotalCents,
      }),
    [payload]
  )

  const invalidate = () => refreshRoom(queryClient, room.code)

  /**
   * One save: the ticket is stored as it is. When every item has someone,
   * it also becomes the bill everyone owes against.
   */
  const saveMutation = useMutation({
    mutationFn: async (): Promise<CheckDto["status"]> => {
      if (readOnly) {
        throw new Error("Only the person who started this can edit it")
      }
      const name = (billName.trim() || room.name.trim() || "Bill").slice(0, 60)
      if (draft) return await draft.onSave({ ...draftState, name })
      const saved = await upsertCheck({
        data: {
          code: room.code,
          checkId: checkId ?? undefined,
          merchant: name,
          paidById,
          isPrecuenta,
          payload,
        },
      })
      setCheckId(saved.id)
      if (split.canConfirm && saved.status !== "CONFIRMED") {
        const confirmed = await confirmCheck({
          data: { code: room.code, checkId: saved.id },
        })
        return confirmed.status
      }
      return saved.status
    },
    onSuccess: async (status) => {
      const left = split.unassignedItemIds.length
      toast.success(
        status === "CONFIRMED"
          ? "Ticket saved"
          : left > 0
            ? `Ticket saved · ${left} ${left === 1 ? "item" : "items"} to assign`
            : "Ticket saved"
      )
      // The draft already moved to its new room.
      if (draft) return
      // Leave /check before invalidate; the index route redirects to the
      // saved bill and would win a race against this home navigation.
      await navigate({ to: "/r/$code", params: { code: room.code } })
      await invalidate()
    },
    onError: (error) => {
      toast.error(error instanceof Error ? error.message : "Could not save")
    },
  })

  function applyOcrDraft(ocr: OcrDraft, nameFromTicket: boolean) {
    const next = ocr.check
      ? checkPayloadFromOcr(ocr.check)
      : emptyCheckPayload()
    setPayload(next)
    const place = tidyPlaceName(ocr.check?.merchant ?? ocr.title ?? "")
    if (!draft && place && ocrSeedsBillName(room.name, nameFromTicket)) {
      const nextName = place.slice(0, 60)
      setBillName(nextName)
      void renameRoom({ data: { code: room.code, name: nextName } })
        .then((updated) => applyRoom(queryClient, updated))
        .catch(() => undefined)
    }
    if (ocr.check?.isPrecuenta) setIsPrecuenta(true)
    setPhase(next.items.length > 0 ? "review" : "assign")
  }

  async function awaitOcrDraft(
    result: Promise<OcrDraft>,
    nameFromTicket: boolean
  ) {
    setOcrPending(true)
    try {
      applyOcrDraft(await result, nameFromTicket)
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not read ticket"
      )
    } finally {
      setOcrPending(false)
    }
  }

  async function onScan(file: File | null, nameFromTicket = false) {
    if (readOnly || !file) return
    if (!onlineManager.isOnline()) {
      setOcrPending(false)
      toast.error("Scanning needs a connection")
      return
    }
    if (draft) {
      setOcrPending(true)
      try {
        await draft.onScan(file, draftState)
      } catch (error) {
        setOcrPending(false)
        toast.error(
          error instanceof Error ? error.message : "Could not start the bill"
        )
      }
      return
    }
    await awaitOcrDraft(
      runClientTicketOcr({
        kind: "dinner",
        sourceBytes: file.size,
        image: compressImageForOcr(file),
        scan: (image) =>
          scanReceipt({
            data: {
              code: room.code,
              imageBase64: image.base64,
              mimeType: image.mimeType,
              mode: "dinner",
            },
          }),
      }),
      nameFromTicket
    )
  }

  const pendingTaken = useRef(false)
  useEffect(() => {
    setBillName((current) =>
      current === savedNameRef.current ? room.name : current
    )
    savedNameRef.current = room.name
  }, [room.name])

  useEffect(() => {
    if (draft || check || pendingTaken.current) return
    pendingTaken.current = true
    const scan = takePendingScan(room.code)
    if (scan) {
      void awaitOcrDraft(scan.result, scan.nameFromTicket)
      return
    }
    const ticket = takePendingTicket(room.code)
    if (ticket) void onScan(ticket.file, ticket.nameFromTicket)
    // Runs once: the photo handed over from the previous screen.
  }, [])

  const payableItems = payableBillItems(payload.items)
  const unassignedCount = payableItems.filter(
    (item) => item.split.mode === "UNASSIGNED"
  ).length

  if (ocrPending && payload.items.length === 0) {
    return (
      <main
        className="page-gutter mx-auto flex min-h-full max-w-content flex-col pt-2"
        aria-busy
      >
        <EditorHeader title="Reading ticket…" pending />
        <p className="mt-1 text-[15px] text-muted-foreground" role="status">
          Pulling the items, tip and total off the photo.
        </p>
        <ul className="group-list mt-5" aria-hidden>
          {[72, 56, 64, 48, 60].map((width) => (
            <li key={width} className="group-row justify-between">
              <Skeleton className="h-4" style={{ width: `${width}%` }} />
              <Skeleton className="h-4 w-12" />
            </li>
          ))}
        </ul>
      </main>
    )
  }

  if (phase === "review") {
    return (
      <main className="page-gutter mx-auto flex min-h-full max-w-content flex-col pt-2">
        <EditorHeader title="Check the ticket" />
        <div className="mt-4 flex flex-col gap-5 pb-6">
          <DinnerNameField
            code={room.code}
            value={billName}
            savedName={room.name}
            onChange={setBillName}
            id="dinner-name-review"
            readOnly={readOnly}
            local={Boolean(draft)}
          />
          {isPrecuenta ? (
            <p className="text-sm text-muted-foreground">Marked as precuenta</p>
          ) : null}
          <OcrReview
            payload={payload}
            currency={room.currency}
            onChange={setPayload}
          />
        </div>
        <div className="action-bar mt-auto">
          <Button
            type="button"
            className="cta-lg"
            onClick={() => setPhase("assign")}
          >
            Continue to assign
          </Button>
        </div>
      </main>
    )
  }

  return (
    <main className="page-gutter mx-auto flex min-h-full max-w-content flex-col pt-2">
      <header>
        <DinnerNameField
          code={room.code}
          value={billName}
          savedName={room.name}
          onChange={setBillName}
          id="dinner-name-assign"
          readOnly={readOnly}
          local={Boolean(draft)}
          variant="title"
        />
        <p className="mt-0.5 text-[15px] text-muted-foreground tabular-nums">
          Ticket · {room.currency}
          {payableItems.length > 0
            ? ` · ${payableItems.length} ${payableItems.length === 1 ? "item" : "items"}`
            : ""}
          {isPrecuenta ? " · Precuenta" : ""}
        </p>
      </header>

      <div className="mt-8 flex flex-col gap-10 pb-8">
        {payload.items.length === 0 && isOnline && !readOnly ? (
          <TicketPhotoPicker
            pending={ocrPending}
            title="Add the ticket"
            hint="Take a photo or pick one from your gallery. Or type the items in below."
            beforePick={requireSignIn}
            onFile={(file) => void onScan(file)}
          />
        ) : null}
        {payload.items.length === 0 && !isOnline && !readOnly ? (
          <p className="text-[15px] text-muted-foreground">
            Scanning needs a connection. Type the items in below.
          </p>
        ) : null}
        {payload.items.length === 0 && readOnly ? (
          <p className="text-[15px] text-muted-foreground">
            The host has not added items yet.
          </p>
        ) : null}

        <BillPeople
          room={room}
          selfMemberId={selfMemberId}
          paidById={paidById}
          onPaidByChange={setPaidById}
          items={payload.items}
          onItemsChange={(nextItems) =>
            setPayload((prev) => ({ ...prev, items: nextItems }))
          }
          readOnly={readOnly}
          local={draft?.people}
        />

        <TicketItemsEditor
          payload={payload}
          setPayload={setPayload}
          members={room.members}
          currency={room.currency}
          selfMemberId={selfMemberId}
          readOnly={readOnly}
        />
      </div>

      {readOnly ? null : (
        <div className="action-bar mt-auto">
          <div className="flex items-center gap-4">
            <div className="min-w-0 flex-1">
              <p className="font-display text-[22px] leading-tight font-bold tabular-nums">
                {formatMoney(split.totalCents, room.currency)}
              </p>
              <p
                className="truncate text-[13px] text-muted-foreground"
                role="status"
              >
                {payableItems.length === 0
                  ? "Add the items"
                  : unassignedCount > 0
                    ? `${unassignedCount} ${unassignedCount === 1 ? "item" : "items"} to assign`
                    : (split.confirmBlockReason ??
                      `Split ${split.shares.length} ${split.shares.length === 1 ? "way" : "ways"}`)}
              </p>
            </div>
            <Button
              type="button"
              className="h-12 shrink-0 px-7 text-[17px] font-semibold"
              disabled={
                saveMutation.isPending ||
                payableItems.length === 0 ||
                // A ticket people already owe against stays complete.
                (check?.status === "CONFIRMED" && !split.canConfirm)
              }
              onClick={() => saveMutation.mutate()}
            >
              {saveMutation.isPending ? "Saving…" : "Save ticket"}
            </Button>
          </div>
        </div>
      )}
    </main>
  )
}

function EditorHeader({
  title,
  pending = false,
}: {
  title: string
  pending?: boolean
}) {
  return (
    <h1 className="flex min-w-0 items-center gap-2 truncate font-display text-[28px] leading-tight font-bold tracking-tight">
      {pending ? <Spinner className="size-5 shrink-0" /> : null}
      {title}
    </h1>
  )
}
