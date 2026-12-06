import { useEffect, useState } from "react"
import type { useNavigate } from "@tanstack/react-router"
import { useMutation } from "@tanstack/react-query"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { toast } from "sonner"
import { z } from "zod"

import { BaseCurrencyPicker } from "@/components/base-currency-picker"
import { TicketPhotoPicker } from "@/components/ticket-photo-picker"
import { WithDisplayName } from "@/components/with-display-name"
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Form, FormField } from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { startBillDraft } from "@/lib/bill-draft"
import type { CompressedImage } from "@/lib/compress-image"
import { nextCreatorName } from "@/lib/clerk-display-name"
import {
  defaultDinnerName,
  getLastCurrency,
  getLastName,
  rememberCurrency,
  rememberName,
} from "@/lib/landing-prefs"
import { rememberMember } from "@/lib/member-storage"
import { markInstallEligible } from "@/lib/pwa-install"
import { useRequireSignIn } from "@/lib/use-auth-user"
import { compressTicketNow, startPendingDinnerScan } from "@/lib/ticket-scan"
import { createRoom } from "@/server/rooms"

const NAME_REQUIRED = "Write your name so the others know who paid"

const dinnerSchema = z.object({
  currency: z.string().min(3),
  creatorName: z
    .string()
    .trim()
    .min(1, NAME_REQUIRED)
    .max(40, "Name is too long"),
})
type DinnerValues = z.infer<typeof dinnerSchema>

export function CreateDinnerForm({
  navigate,
  displayName = "",
}: {
  navigate: ReturnType<typeof useNavigate>
  displayName?: string
}) {
  return (
    <WithDisplayName serverName={displayName}>
      {(resolved) => (
        <CreateDinnerFields navigate={navigate} displayName={resolved} />
      )}
    </WithDisplayName>
  )
}

function CreateDinnerFields({
  navigate,
  displayName,
}: {
  navigate: ReturnType<typeof useNavigate>
  displayName: string
}) {
  const form = useForm<DinnerValues>({
    resolver: zodResolver(dinnerSchema),
    defaultValues: { currency: "USD", creatorName: displayName },
  })
  const [editCurrency, setEditCurrency] = useState(false)
  const currency = form.watch("currency")
  const requireSignIn = useRequireSignIn()
  const nameEdited = Boolean(form.formState.dirtyFields.creatorName)

  useEffect(() => {
    const lastCurrency = getLastCurrency()
    if (lastCurrency) form.setValue("currency", lastCurrency)
  }, [form])

  useEffect(() => {
    if (nameEdited) return
    const next = nextCreatorName({
      clerkName: displayName,
      lastName: getLastName(),
    })
    if (!next || form.getValues("creatorName") === next) return
    form.setValue("creatorName", next, {
      shouldDirty: false,
      shouldValidate: false,
    })
  }, [displayName, form, nameEdited])

  const mutation = useMutation({
    mutationFn: (data: {
      creatorName: string
      currency: string
      ticket: File | null
      compressed?: Promise<CompressedImage>
    }) =>
      createRoom({
        data: {
          name: defaultDinnerName(),
          currency: data.currency,
          currencies: [data.currency],
          memberNames: [data.creatorName],
          kind: "DINNER",
        },
      }),
    onSuccess: async (room, variables) => {
      rememberMember(room.code, room.members[0].id)
      markInstallEligible()
      if (variables.ticket && variables.compressed) {
        startPendingDinnerScan({
          code: room.code,
          image: variables.compressed,
          nameFromTicket: true,
        })
        await navigate({ to: "/r/$code/check", params: { code: room.code } })
        return
      }
      await navigate({ to: "/r/$code", params: { code: room.code } })
    },
    onError: (error) => {
      toast.error(
        error instanceof Error ? error.message : "Could not start the bill"
      )
    },
  })

  function start(values: DinnerValues, ticket: File | null) {
    const creatorName = values.creatorName.trim()
    rememberName(creatorName)
    rememberCurrency(values.currency)
    if (!ticket) {
      // Typed by hand: nothing is saved until the bill has items or people.
      startBillDraft({
        name: defaultDinnerName(),
        currency: values.currency,
        creatorName,
      })
      void navigate({ to: "/bill/new" })
      return
    }
    const compressed = compressTicketNow(ticket)
    mutation.mutate({
      creatorName,
      currency: values.currency,
      ticket,
      compressed,
    })
  }

  /** Synchronous so the file picker still opens inside the tap. */
  function nameReady(): boolean {
    const name = form.getValues("creatorName").trim()
    if (name && name.length <= 40) return true
    form.setError("creatorName", {
      message: name ? "Name is too long" : NAME_REQUIRED,
    })
    form.setFocus("creatorName")
    return false
  }

  const scanning = mutation.isPending && Boolean(mutation.variables.ticket)

  return (
    <Form {...form}>
      <form
        onSubmit={form.handleSubmit((values) => start(values, null))}
        className="flex flex-col gap-4"
      >
        <FieldGroup className="gap-4">
          <FormField
            control={form.control}
            name="creatorName"
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid || undefined}>
                <FieldLabel htmlFor="creator-name">Your name</FieldLabel>
                <Input
                  id="creator-name"
                  placeholder="Ana"
                  autoComplete="given-name"
                  enterKeyHint="done"
                  aria-invalid={fieldState.invalid}
                  {...field}
                />
                {fieldState.error ? (
                  <FieldError>{fieldState.error.message}</FieldError>
                ) : null}
              </Field>
            )}
          />

          <FormField
            control={form.control}
            name="currency"
            render={({ field }) => (
              <Field>
                {editCurrency ? (
                  <>
                    <FieldLabel>Currency</FieldLabel>
                    <BaseCurrencyPicker
                      value={field.value}
                      onChange={(next) => {
                        field.onChange(next)
                        setEditCurrency(false)
                      }}
                    />
                  </>
                ) : (
                  <div className="-mt-1 flex min-h-11 items-center justify-between gap-3">
                    <p className="text-[15px] text-muted-foreground">
                      Paying in{" "}
                      <span className="font-semibold text-foreground">
                        {currency}
                      </span>
                    </p>
                    <button
                      type="button"
                      className="text-action text-[15px]"
                      onClick={() => setEditCurrency(true)}
                    >
                      Change currency
                    </button>
                  </div>
                )}
              </Field>
            )}
          />
        </FieldGroup>

        <TicketPhotoPicker
          pending={mutation.isPending}
          pendingLabel={scanning ? "Reading ticket…" : "Starting…"}
          beforePick={() => nameReady() && requireSignIn()}
          onFile={(file) => {
            if (!file) return
            void form.handleSubmit((values) => start(values, file))()
          }}
          className="mt-1"
        />

        <button
          type="submit"
          disabled={mutation.isPending}
          className="text-action gap-1.5 self-center text-[15px]"
        >
          Create without a ticket
        </button>
      </form>
    </Form>
  )
}
