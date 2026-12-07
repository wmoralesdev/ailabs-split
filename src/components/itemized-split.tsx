import { useState } from "react"
import type { Dispatch, SetStateAction } from "react"
import { onlineManager } from "@tanstack/react-query"
import { toast } from "sonner"

import { OcrReview } from "@/components/dinner/ocr-review"
import { TicketItemsEditor } from "@/components/dinner/ticket-items-editor"
import { TicketPhotoPicker } from "@/components/ticket-photo-picker"
import { Button } from "@/components/ui/button"
import { tidyPlaceName } from "@/lib/dinner-labels"
import { payableBillItems } from "@/lib/dinner-split"
import type { CheckPayload } from "@/lib/dinner-split"
import { compressImageForOcr } from "@/lib/compress-image"
import { runClientTicketOcr } from "@/lib/ocr-log"
import { useOnlineStatus } from "@/lib/online-status"
import { checkPayloadFromOcr } from "@/lib/receipt-ocr"
import { useRequireSignIn } from "@/lib/use-auth-user"
import { scanReceipt } from "@/server/ocr"
import type { RoomMemberDto } from "@/server/rooms"

/**
 * A trip expense or house charge split item by item: scan or type the
 * ticket, then say who had what. The total comes from the items.
 */
export function ItemizedSplit({
  code,
  payload,
  setPayload,
  members,
  currency,
  selfMemberId,
  onPlaceName,
}: {
  code: string
  payload: CheckPayload
  setPayload: Dispatch<SetStateAction<CheckPayload>>
  members: RoomMemberDto[]
  currency: string
  selfMemberId: string
  /** The place printed on a scanned ticket, to fill an empty title. */
  onPlaceName?: (name: string) => void
}) {
  const isOnline = useOnlineStatus()
  const requireSignIn = useRequireSignIn()
  const [scanPending, setScanPending] = useState(false)
  const [reviewing, setReviewing] = useState(false)
  const hasItems = payableBillItems(payload.items).length > 0

  async function onScan(file: File | null) {
    if (!file) return
    if (!onlineManager.isOnline()) {
      toast.error("Scanning needs a connection")
      return
    }
    setScanPending(true)
    try {
      const ocr = await runClientTicketOcr({
        kind: "itemized",
        sourceBytes: file.size,
        image: compressImageForOcr(file),
        scan: (image) =>
          scanReceipt({
            data: {
              code,
              imageBase64: image.base64,
              mimeType: image.mimeType,
              mode: "dinner",
            },
          }),
      })
      const next = ocr.check ? checkPayloadFromOcr(ocr.check) : null
      if (!next || next.items.length === 0) {
        toast.error("Could not find items on that photo. Type them in below.")
        return
      }
      setPayload({ ...next, items: payableBillItems(next.items) })
      const place = tidyPlaceName(ocr.check?.merchant ?? ocr.title ?? "")
      if (place) onPlaceName?.(place.slice(0, 80))
      setReviewing(true)
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not read ticket"
      )
    } finally {
      setScanPending(false)
    }
  }

  if (reviewing) {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-[15px] text-muted-foreground">
          Check the items against the ticket, then say who had what.
        </p>
        <OcrReview
          payload={payload}
          currency={currency}
          onChange={setPayload}
        />
        <Button
          type="button"
          variant="secondary"
          className="btn-tint w-full"
          onClick={() => setReviewing(false)}
        >
          Continue to assign
        </Button>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-10">
      {!hasItems && isOnline ? (
        <TicketPhotoPicker
          pending={scanPending}
          title="Add the ticket"
          hint="Take a photo or pick one from your gallery. Or type the items in below."
          beforePick={requireSignIn}
          onFile={(file) => void onScan(file)}
        />
      ) : null}
      <TicketItemsEditor
        payload={payload}
        setPayload={setPayload}
        members={members}
        currency={currency}
        selfMemberId={selfMemberId}
      />
    </div>
  )
}
