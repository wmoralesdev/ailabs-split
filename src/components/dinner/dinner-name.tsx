import { useEffect, useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import { rememberRecentTrip } from "@/lib/recent-trips"
import { roomKeys } from "@/lib/room-query"
import { renameRoom } from "@/server/rooms"

export function useRenameDinner(code: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (name: string) => renameRoom({ data: { code, name } }),
    onSuccess: async (room) => {
      rememberRecentTrip({
        code: room.code,
        name: room.name,
        kind: room.kind,
      })
      await queryClient.invalidateQueries({ queryKey: roomKeys.room(code) })
      toast.success("Bill renamed")
    },
    onError: (error) => {
      toast.error(
        error instanceof Error ? error.message : "Could not rename bill"
      )
    },
  })
}

export function DinnerNameField({
  code,
  value,
  savedName,
  onChange,
  id = "dinner-name",
  readOnly = false,
  variant = "field",
  local = false,
}: {
  code: string
  value: string
  savedName: string
  onChange: (name: string) => void
  id?: string
  readOnly?: boolean
  /** "title": the page heading itself, edited in place. */
  variant?: "field" | "title"
  /** A bill not saved yet: the name goes in with the first save. */
  local?: boolean
}) {
  const rename = useRenameDinner(code)

  function commit() {
    const trimmed = value.trim()
    if (!trimmed) {
      onChange(savedName)
      return
    }
    if (local || trimmed === savedName) return
    rename.mutate(trimmed)
  }

  if (variant === "title") {
    return (
      <h1 className="min-w-0">
        {readOnly ? (
          <span className="block truncate font-display text-[34px] leading-tight font-bold tracking-tight">
            {savedName}
          </span>
        ) : (
          <input
            id={id}
            aria-label="Ticket name"
            value={value}
            onChange={(event) => onChange(event.target.value)}
            onBlur={commit}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return
              event.preventDefault()
              event.currentTarget.blur()
            }}
            placeholder="Name this ticket"
            maxLength={60}
            autoComplete="off"
            enterKeyHint="done"
            className="-mx-2 w-[calc(100%+1rem)] rounded-xl bg-transparent px-2 font-display text-[34px] leading-tight font-bold tracking-tight transition-colors outline-none placeholder:text-muted-foreground hover:bg-muted/60 focus-visible:bg-card focus-visible:ring-2 focus-visible:ring-ring"
          />
        )}
      </h1>
    )
  }

  if (readOnly) {
    return (
      <div className="grid gap-1.5">
        <p className="text-[13px] font-medium text-muted-foreground">Bill</p>
        <p className="text-[15px]">{savedName}</p>
      </div>
    )
  }

  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>Bill</Label>
      <Input
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return
          event.preventDefault()
          event.currentTarget.blur()
        }}
        placeholder="Tuesday lunch"
        maxLength={60}
        autoComplete="off"
        enterKeyHint="done"
      />
    </div>
  )
}

export function RenameDinnerSheet({
  open,
  onOpenChange,
  code,
  name,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  code: string
  name: string
}) {
  const [draft, setDraft] = useState(name)
  const rename = useRenameDinner(code)

  useEffect(() => {
    if (open) setDraft(name)
  }, [open, name])

  const trimmed = draft.trim()

  function save() {
    if (!trimmed) return
    if (trimmed === name.trim()) {
      onOpenChange(false)
      return
    }
    rename.mutate(trimmed, {
      onSuccess: () => onOpenChange(false),
    })
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        className="pb-safe gap-0 rounded-t-3xl px-4 pt-5"
      >
        <SheetHeader className="gap-1 p-0 text-left">
          <SheetTitle className="font-display text-[22px] font-bold tracking-tight">
            Bill name
          </SheetTitle>
          <SheetDescription className="text-[15px] leading-snug text-muted-foreground">
            What to call this bill.
          </SheetDescription>
        </SheetHeader>
        <form
          className="mt-4"
          onSubmit={(event) => {
            event.preventDefault()
            save()
          }}
        >
          <div className="grid gap-1.5">
            <Label htmlFor="dinner-name">Bill</Label>
            <Input
              id="dinner-name"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onFocus={(event) => event.currentTarget.select()}
              maxLength={60}
              autoComplete="off"
              enterKeyHint="done"
              placeholder="Tuesday lunch"
              autoFocus
            />
          </div>
          <SheetFooter className="mt-4 flex-col gap-2 p-0">
            <Button
              type="submit"
              className="cta-lg"
              disabled={!trimmed || rename.isPending}
            >
              {rename.isPending ? "Saving…" : "Save name"}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  )
}
