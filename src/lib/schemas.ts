import { z } from "zod"

import { isEmail, normalizeEmail } from "@/lib/email-address"

import { HOUSE_CATEGORIES } from "./house-categories"
import {
  PAY_ACCOUNT_MAX,
  PAY_ACCOUNT_TYPES,
  PAY_LABEL_MAX,
  normalizePayText,
} from "./pay-details"
import {
  PAYMENT_PROOF_MAX_BASE64_CHARS,
  PAYMENT_PROOF_MIME_TYPES,
} from "./payment-proof"
import { normalizeRoomCode } from "./room-code"

export const currencyCodeSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z]{3}$/, "Use a 3-letter currency code")
  .transform((value) => value.toUpperCase())

export const roomCodeSchema = z
  .string()
  .transform(normalizeRoomCode)
  .pipe(
    z
      .string()
      .min(6, "Trip code must be 6–8 characters")
      .max(8, "Trip code must be 6–8 characters")
  )

export const memberNameSchema = z
  .string()
  .trim()
  .min(1, "Enter a name")
  .max(40, "Name is too long")

export const emailSchema = z
  .string()
  .trim()
  .max(254, "Email is too long")
  .transform(normalizeEmail)
  .refine(isEmail, "Check the email")

/** People added by name who also got an email; matched to seats by name. */
export const personInvitesSchema = z
  .array(z.object({ name: memberNameSchema, email: emailSchema }))
  .max(30)
  .optional()
  .default([])

export const splitModeSchema = z.enum(["EQUAL", "PARTS", "AMOUNT"])
export type SplitMode = z.infer<typeof splitModeSchema>

export type { RoomKind } from "./room-kind"
/** createRoom stays Bill/Trip. Houses use createHouse in a later PR. */
export const roomKindSchema = z.enum(["TRIP", "DINNER"])

export const checkStatusSchema = z.enum(["DRAFT", "CONFIRMED"])
export type CheckStatus = z.infer<typeof checkStatusSchema>

export const itemSplitSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("UNASSIGNED") }),
  z.object({
    mode: z.literal("EQUAL"),
    memberIds: z.array(z.string().min(1)).min(1),
  }),
  z.object({
    mode: z.literal("PARTS"),
    parts: z
      .array(
        z.object({
          memberId: z.string().min(1),
          weight: z.number().int().min(0),
        })
      )
      .min(1),
  }),
  z.object({
    mode: z.literal("QUANTITY"),
    shares: z
      .array(
        z.object({
          memberId: z.string().min(1),
          quantity: z.number().positive(),
        })
      )
      .min(1),
  }),
  z.object({
    mode: z.literal("AMOUNT"),
    shares: z
      .array(
        z.object({
          memberId: z.string().min(1),
          amountCents: z.number().int().min(0),
        })
      )
      .min(1),
  }),
])

export const lineItemSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1).max(120),
  quantity: z.number().positive(),
  unitPriceCents: z.number().int().min(0),
  amountCents: z.number().int().min(0),
  modifiers: z.array(z.string().max(80)).max(12),
  source: z.enum(["OCR", "MANUAL"]),
  confidence: z.number().min(0).max(1).nullable(),
  split: itemSplitSchema,
})

export const adjustmentKindSchema = z.enum(["TAX", "FEE", "DISCOUNT", "TIP"])

export const adjustmentSchema = z.object({
  id: z.string().min(1),
  kind: adjustmentKindSchema,
  name: z.string().trim().min(1).max(80),
  amountCents: z.number().int(),
  percent: z.number().nullable().optional(),
  allocate: z.literal("BY_ITEMS"),
  source: z.enum(["OCR", "MANUAL"]),
  confidence: z.number().min(0).max(1).nullable(),
})

export const tipConfigSchema = z.object({
  percent: z.number().nullable(),
  source: z.enum(["TICKET", "MANUAL", "NONE"]),
  printedCents: z.number().int().nullable(),
  amountCents: z.number().int().min(0),
})

export const checkPayloadSchema = z.object({
  items: z.array(lineItemSchema),
  adjustments: z.array(adjustmentSchema),
  tip: tipConfigSchema,
  notedSubtotalCents: z.number().int().nullable(),
  notedTotalCents: z.number().int().nullable(),
  rawText: z.string().max(20_000).optional(),
})

export type CheckPayloadInput = z.infer<typeof checkPayloadSchema>

export const expenseCategorySchema = z
  .string()
  .trim()
  .max(32, "Category is too long")
  .optional()
  .transform((value) => (value ? value : undefined))

export const createRoomSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Give it a name")
      .max(60, "Name is too long"),
    currency: currencyCodeSchema,
    currencies: z.array(currencyCodeSchema).optional().default([]),
    fxRates: z.record(currencyCodeSchema, z.number().positive()).optional(),
    memberNames: z.array(memberNameSchema).min(1, "Add your name"),
    invites: personInvitesSchema,
    kind: roomKindSchema.optional().default("TRIP"),
  })
  .superRefine((value, ctx) => {
    if (value.kind === "TRIP" && value.memberNames.length < 2) {
      ctx.addIssue({
        code: "custom",
        message: "Add at least two members",
        path: ["memberNames"],
      })
    }
  })

export const addRoomMembersSchema = z.object({
  code: roomCodeSchema,
  names: z.array(memberNameSchema).min(1, "Add at least one name"),
  invites: personInvitesSchema,
})

export const inviteRoomMembersSchema = z.object({
  code: roomCodeSchema,
  viewerMemberId: z.string().min(1).optional(),
  invites: z
    .array(z.object({ memberId: z.string().min(1), email: emailSchema }))
    .min(1, "Add an email")
    .max(30),
})

export const acceptInviteSchema = z.object({
  token: z.string().trim().min(10).max(100),
})

export const saveContactSchema = z.object({
  id: z.string().min(1).optional(),
  name: memberNameSchema,
  /** Main first. Empty means no email. */
  emails: z.array(emailSchema).max(5, "Up to 5 emails").default([]),
})

export const deleteContactSchema = z.object({ id: z.string().min(1) })

export const renameRoomMemberSchema = z.object({
  code: roomCodeSchema,
  memberId: z.string().min(1, "Missing person"),
  name: memberNameSchema,
  /** Set when the seat was replaced by a contact that has an email. */
  email: emailSchema.optional(),
})

export const savePayDetailsSchema = z.object({
  code: roomCodeSchema,
  memberId: z.string().min(1, "Missing person"),
  viewerMemberId: z.string().min(1).optional(),
  account: z
    .string()
    .transform(normalizePayText)
    .pipe(
      z
        .string()
        .max(PAY_ACCOUNT_MAX, "That number is too long")
        .regex(/^[A-Za-z0-9 .-]*$/, "Use letters, numbers and dashes")
    ),
  label: z
    .string()
    .transform(normalizePayText)
    .pipe(z.string().max(PAY_LABEL_MAX, "Keep the bank short"))
    .optional(),
  accountType: z.enum(PAY_ACCOUNT_TYPES).nullable().optional(),
})

export const removeRoomMemberSchema = z.object({
  code: roomCodeSchema,
  memberId: z.string().min(1, "Missing person"),
})

export const renameRoomSchema = z.object({
  code: roomCodeSchema,
  name: z.string().trim().min(1, "Give it a name").max(60, "Name is too long"),
})

export const upsertCheckSchema = z.object({
  code: roomCodeSchema,
  checkId: z.string().min(1).optional(),
  merchant: z.string().trim().min(1, "Name the bill").max(80),
  paidById: z.string().min(1, "Pick who paid"),
  isPrecuenta: z.boolean().default(false),
  payload: checkPayloadSchema,
})

/**
 * A bill started without a ticket lives only on the device until it has
 * something worth keeping. This creates the room, its people and (when there
 * are items) the ticket in one go. People carry device-side ids that the
 * payload's splits and `paidByDraftId` point at; the server swaps them.
 */
export const createBillSchema = z
  .object({
    name: z.string().trim().min(1, "Name the bill").max(60, "Name is too long"),
    currency: currencyCodeSchema,
    /** The creator first. */
    people: z
      .array(
        z.object({ draftId: z.string().min(1).max(64), name: memberNameSchema })
      )
      .min(1, "Add your name")
      .max(40, "Too many people"),
    invites: personInvitesSchema,
    paidByDraftId: z.string().min(1, "Pick who paid"),
    isPrecuenta: z.boolean().default(false),
    /** Absent when the bill starts from a scan: the photo fills it in after. */
    payload: checkPayloadSchema.optional(),
  })
  .superRefine((value, ctx) => {
    const ids = new Set(value.people.map((person) => person.draftId))
    if (ids.size !== value.people.length) {
      ctx.addIssue({ code: "custom", message: "Duplicate person" })
    }
    if (!ids.has(value.paidByDraftId)) {
      ctx.addIssue({ code: "custom", message: "Payer is not on this bill" })
    }
    if (value.payload && value.payload.items.length === 0) {
      ctx.addIssue({ code: "custom", message: "Add the items" })
    }
  })

export const confirmCheckSchema = z.object({
  code: roomCodeSchema,
  checkId: z.string().min(1, "Missing check"),
})

export const deleteCheckSchema = z.object({
  code: roomCodeSchema,
  checkId: z.string().min(1, "Missing check"),
})

export const deleteRoomSchema = z.object({
  code: roomCodeSchema,
})

export const hideRoomSchema = z.object({
  code: roomCodeSchema,
})

export const revertCheckSchema = z.object({
  code: roomCodeSchema,
  checkId: z.string().min(1, "Missing check"),
})

export const joinRoomSchema = z.object({
  code: roomCodeSchema,
})

export const claimMemberSchema = z.object({
  code: roomCodeSchema,
  memberId: z.string().min(1, "Missing member"),
})

export const getRoomByCodeSchema = z.object({
  code: roomCodeSchema,
  /** Ignored: the viewer's seat is the signed-in account. Kept so old clients still typecheck. */
  viewerMemberId: z.string().min(1).optional(),
})

export const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date")

export const createHouseSchema = z.object({
  name: z.string().trim().min(1, "Name your house").max(60, "Name is too long"),
  currency: currencyCodeSchema,
  joinedOn: isoDateSchema.optional(),
  housemateNames: z.array(memberNameSchema).max(20).optional().default([]),
  invites: personInvitesSchema,
})

export const claimHousemateSchema = z.object({
  code: roomCodeSchema,
  memberId: z.string().min(1, "Missing person"),
})

export const joinHouseAsHousemateSchema = z.object({
  code: roomCodeSchema,
})

export const joinHouseAsGuestSchema = z.object({
  code: roomCodeSchema,
})

export const claimHouseGuestSchema = z.object({
  code: roomCodeSchema,
  memberId: z.string().min(1, "Missing person"),
})

const houseActorSchema = z.object({
  code: roomCodeSchema,
  viewerMemberId: z.string().min(1).optional(),
})

export const addHousePeopleSchema = houseActorSchema.extend({
  names: z.array(memberNameSchema).min(1, "Add a name").max(20),
  isGuest: z.boolean(),
  invites: personInvitesSchema,
})

export const renameHouseMemberSchema = houseActorSchema.extend({
  memberId: z.string().min(1, "Missing person"),
  name: memberNameSchema,
})

export const setHouseMemberStaySchema = houseActorSchema.extend({
  memberId: z.string().min(1, "Missing person"),
  joinedOn: isoDateSchema.nullable().optional(),
  leftOn: isoDateSchema.nullable().optional(),
})

export const setHouseMemberKindSchema = houseActorSchema.extend({
  memberId: z.string().min(1, "Missing person"),
  isGuest: z.boolean(),
})

export const removeHouseMemberSchema = houseActorSchema.extend({
  memberId: z.string().min(1, "Missing person"),
})

export const transferHouseSchema = houseActorSchema.extend({
  toMemberId: z.string().min(1, "Pick who takes the house"),
})

export const houseCategorySchema = z.enum(HOUSE_CATEGORIES)

export const monthKeySchema = z.string().regex(/^\d{4}-\d{2}$/, "Pick a month")

export const expenseSplitSchema = z.object({
  memberId: z.string().min(1),
  weight: z.number().int().min(0).optional(),
  amountCents: z.number().int().min(0).optional(),
})

export const paymentProofSchema = z.object({
  base64: z
    .string()
    .min(32, "Photo is too small")
    .max(
      PAYMENT_PROOF_MAX_BASE64_CHARS,
      "Photo is too large (max ~1MB). Try a closer crop."
    ),
  mimeType: z.enum(PAYMENT_PROOF_MIME_TYPES),
})

const houseChargeWriteBaseSchema = houseActorSchema.extend({
  title: z.string().trim().min(1, "What was it?").max(80, "Title is too long"),
  amountCents: z.number().int().positive("Enter a valid amount"),
  category: houseCategorySchema,
  paidById: z.string().min(1, "Pick who paid"),
  periodMonth: monthKeySchema,
  paidOn: isoDateSchema,
  splitMode: splitModeSchema.default("EQUAL"),
  splits: z.array(expenseSplitSchema).min(1, "Pick at least one person"),
  receipt: paymentProofSchema.optional(),
  /** Split item by item: the server derives amount and shares from this ticket. */
  itemized: checkPayloadSchema.optional(),
})

function validateHouseChargeWrite(
  value: z.infer<typeof houseChargeWriteBaseSchema>,
  ctx: z.RefinementCtx
) {
  if (value.splitMode === "AMOUNT") {
    let sum = 0
    for (const split of value.splits) {
      if (typeof split.amountCents !== "number") {
        ctx.addIssue({
          code: "custom",
          message: "Every person needs an amount",
          path: ["splits"],
        })
        return
      }
      sum += split.amountCents
    }
    if (sum !== value.amountCents) {
      ctx.addIssue({
        code: "custom",
        message: "Custom amounts must sum to the total",
        path: ["splits"],
      })
    }
  }
  if (value.splitMode === "PARTS") {
    const totalWeight = value.splits.reduce(
      (total, split) => total + (split.weight ?? 0),
      0
    )
    if (totalWeight <= 0) {
      ctx.addIssue({
        code: "custom",
        message: "Give at least one person some parts",
        path: ["splits"],
      })
    }
  }
}

export const addHouseChargeSchema = houseChargeWriteBaseSchema.superRefine(
  validateHouseChargeWrite
)

export const updateHouseChargeSchema = houseChargeWriteBaseSchema
  .extend({
    expenseId: z.string().min(1, "Missing charge"),
  })
  .superRefine(validateHouseChargeWrite)

export const deleteHouseChargeSchema = houseActorSchema.extend({
  expenseId: z.string().min(1, "Missing charge"),
})

export const templateKindSchema = z.enum(["FIXED", "VARIABLE"])

export const saveRecurringTemplateSchema = houseActorSchema
  .extend({
    templateId: z.string().min(1).optional(),
    title: z
      .string()
      .trim()
      .min(1, "What was it?")
      .max(80, "Title is too long"),
    category: houseCategorySchema,
    kind: templateKindSchema,
    amountCents: z.number().int().positive("Enter a valid amount").nullable(),
    dueDay: z.number().int().min(1, "Pick a due day").max(28, "Use day 1–28"),
    paidById: z.string().min(1, "Pick who paid"),
    splitMode: splitModeSchema.default("EQUAL"),
    startMonth: monthKeySchema,
    splits: z.array(expenseSplitSchema).min(1, "Pick at least one person"),
  })
  .superRefine((value, ctx) => {
    if (value.kind === "FIXED") {
      if (value.amountCents == null) {
        ctx.addIssue({
          code: "custom",
          message: "Enter a valid amount",
          path: ["amountCents"],
        })
      }
      if (value.splitMode === "AMOUNT" && value.amountCents != null) {
        const sum = value.splits.reduce(
          (total, split) => total + (split.amountCents ?? 0),
          0
        )
        if (sum !== value.amountCents) {
          ctx.addIssue({
            code: "custom",
            message: "Custom amounts must sum to the total",
            path: ["splits"],
          })
        }
      }
    } else if (value.splitMode === "AMOUNT") {
      ctx.addIssue({
        code: "custom",
        message: "Variable templates use Equal or Parts",
        path: ["splitMode"],
      })
    }
    if (value.splitMode === "PARTS") {
      const totalWeight = value.splits.reduce(
        (total, split) => total + (split.weight ?? 0),
        0
      )
      if (totalWeight <= 0) {
        ctx.addIssue({
          code: "custom",
          message: "Give at least one person some parts",
          path: ["splits"],
        })
      }
    }
  })

export const archiveRecurringTemplateSchema = houseActorSchema.extend({
  templateId: z.string().min(1, "Missing template"),
})

export const confirmDueChargeSchema = houseActorSchema.extend({
  templateId: z.string().min(1, "Missing template"),
  periodMonth: monthKeySchema,
  title: z.string().trim().min(1).max(80).optional(),
  amountCents: z.number().int().positive("Enter a valid amount").optional(),
  category: houseCategorySchema.optional(),
  paidById: z.string().min(1).optional(),
  paidOn: isoDateSchema.optional(),
  splitMode: splitModeSchema.optional(),
  splits: z.array(expenseSplitSchema).min(1).optional(),
  receipt: paymentProofSchema.optional(),
})

export const skipDueChargeSchema = houseActorSchema.extend({
  templateId: z.string().min(1, "Missing template"),
  periodMonth: monthKeySchema,
})

export const undoSkipDueSchema = skipDueChargeSchema

const expenseWriteBaseSchema = z.object({
  code: roomCodeSchema,
  title: z
    .string()
    .trim()
    .min(1, "Add a short title")
    .max(80, "Title is too long"),
  amountCents: z.number().int().positive("Enter a valid amount"),
  category: expenseCategorySchema,
  currency: currencyCodeSchema.optional(),
  paidById: z.string().min(1, "Pick who paid"),
  splitMode: splitModeSchema.default("EQUAL"),
  isPersonal: z.boolean().default(false),
  splits: z.array(expenseSplitSchema).min(1, "Pick at least one person"),
  /** Split item by item: the server derives amount and shares from this ticket. */
  itemized: checkPayloadSchema.optional(),
})

function validateExpenseWrite(
  value: z.infer<typeof expenseWriteBaseSchema>,
  ctx: z.RefinementCtx
) {
  if (value.isPersonal) {
    if (value.itemized) {
      ctx.addIssue({
        code: "custom",
        message: "Personal expenses can't be split by item",
        path: ["itemized"],
      })
    }
    if (
      value.splits.length !== 1 ||
      value.splits[0]?.memberId !== value.paidById
    ) {
      ctx.addIssue({
        code: "custom",
        message: "Personal expenses must be assigned only to you",
        path: ["splits"],
      })
    }
    return
  }

  if (value.splitMode === "AMOUNT") {
    let sum = 0
    for (const split of value.splits) {
      if (typeof split.amountCents !== "number") {
        ctx.addIssue({
          code: "custom",
          message: "Every person needs an amount",
          path: ["splits"],
        })
        return
      }
      sum += split.amountCents
    }
    if (sum !== value.amountCents) {
      ctx.addIssue({
        code: "custom",
        message: "Custom amounts must sum to the total",
        path: ["splits"],
      })
    }
  }

  if (value.splitMode === "PARTS") {
    const totalWeight = value.splits.reduce(
      (total, split) => total + (split.weight ?? 0),
      0
    )
    if (totalWeight <= 0) {
      ctx.addIssue({
        code: "custom",
        message: "Give at least one person some parts",
        path: ["splits"],
      })
    }
  }
}

export const addExpenseSchema =
  expenseWriteBaseSchema.superRefine(validateExpenseWrite)

export const updateExpenseSchema = expenseWriteBaseSchema
  .extend({
    expenseId: z.string().min(1, "Missing expense"),
  })
  .superRefine(validateExpenseWrite)

export const deleteExpenseSchema = z.object({
  code: roomCodeSchema,
  expenseId: z.string().min(1, "Missing expense"),
})

export const reorderExpensesSchema = z.object({
  code: roomCodeSchema,
  expenseIds: z.array(z.string().min(1)).min(1, "Nothing to reorder"),
})

export const recordHousePaymentSchema = houseActorSchema.extend({
  fromMemberId: z.string().min(1, "Pick who paid"),
  toMemberId: z.string().min(1, "Pick who received"),
  amountCents: z.number().int().positive("Enter a valid amount"),
  proof: paymentProofSchema.optional(),
})

export const deleteHousePaymentSchema = houseActorSchema.extend({
  settlementId: z.string().min(1, "Missing payment"),
})

export const recordSettlementSchema = z.object({
  code: roomCodeSchema,
  fromMemberId: z.string().min(1, "Pick who paid"),
  toMemberId: z.string().min(1, "Pick who received"),
  amountCents: z.number().int().positive("Enter a valid amount"),
  currency: currencyCodeSchema.optional(),
  proof: paymentProofSchema.optional(),
})

export const deleteSettlementSchema = z.object({
  code: roomCodeSchema,
  settlementId: z.string().min(1, "Missing settlement"),
})

export const recordSettlementItemSchema = recordSettlementSchema.omit({
  proof: true,
})

export const recordSettlementsSchema = z.object({
  items: z
    .array(recordSettlementItemSchema)
    .min(1, "Nothing to record")
    .max(20, "Too many payments at once"),
  proof: paymentProofSchema.optional(),
})

export const deleteSettlementsSchema = z.object({
  items: z
    .array(deleteSettlementSchema)
    .min(1, "Nothing to undo")
    .max(20, "Too many payments at once"),
})

export const getSettlementProofSchema = z.object({
  code: roomCodeSchema,
  settlementId: z.string().min(1, "Missing settlement"),
})

export const getHouseReceiptPhotoSchema = z.object({
  code: roomCodeSchema,
  expenseId: z.string().min(1, "Missing charge"),
})

export const getHouseRowBalancesSchema = z.object({
  items: z
    .array(
      z.object({
        code: roomCodeSchema,
        memberId: z.string().min(1, "Missing person"),
      })
    )
    .max(20),
})

export const fxCalibrationSampleSchema = z.object({
  appCents: z.number().int().positive("Enter a valid app amount"),
  bankCents: z.number().int().positive("Enter a valid bank charge"),
  expenseId: z.string().min(1).optional(),
})

export const calibrateRoomFxSchema = z.object({
  code: roomCodeSchema,
  samples: z
    .array(fxCalibrationSampleSchema)
    .min(1, "Add at least one bank charge")
    .max(5, "Use up to 5 charges"),
})

export type CreateHouseInput = z.input<typeof createHouseSchema>
export type ClaimHousemateInput = z.input<typeof claimHousemateSchema>
export type JoinHouseAsHousemateInput = z.input<
  typeof joinHouseAsHousemateSchema
>
export type JoinHouseAsGuestInput = z.input<typeof joinHouseAsGuestSchema>
export type ClaimHouseGuestInput = z.input<typeof claimHouseGuestSchema>
export type AddHousePeopleInput = z.input<typeof addHousePeopleSchema>
export type RenameHouseMemberInput = z.input<typeof renameHouseMemberSchema>
export type SetHouseMemberStayInput = z.input<typeof setHouseMemberStaySchema>
export type SetHouseMemberKindInput = z.input<typeof setHouseMemberKindSchema>
export type RemoveHouseMemberInput = z.input<typeof removeHouseMemberSchema>
export type TransferHouseInput = z.input<typeof transferHouseSchema>
export type AddHouseChargeInput = z.input<typeof addHouseChargeSchema>
export type UpdateHouseChargeInput = z.input<typeof updateHouseChargeSchema>
export type DeleteHouseChargeInput = z.input<typeof deleteHouseChargeSchema>
export type SaveRecurringTemplateInput = z.input<
  typeof saveRecurringTemplateSchema
>
export type ArchiveRecurringTemplateInput = z.input<
  typeof archiveRecurringTemplateSchema
>
export type ConfirmDueChargeInput = z.input<typeof confirmDueChargeSchema>
export type SkipDueChargeInput = z.input<typeof skipDueChargeSchema>
export type UndoSkipDueInput = z.input<typeof undoSkipDueSchema>
export type RecordHousePaymentInput = z.input<typeof recordHousePaymentSchema>
export type DeleteHousePaymentInput = z.input<typeof deleteHousePaymentSchema>
export type CreateRoomInput = z.input<typeof createRoomSchema>
export type AddRoomMembersInput = z.input<typeof addRoomMembersSchema>
export type RenameRoomMemberInput = z.input<typeof renameRoomMemberSchema>
export type RemoveRoomMemberInput = z.input<typeof removeRoomMemberSchema>
export type SavePayDetailsInput = z.input<typeof savePayDetailsSchema>
export type UpsertCheckInput = z.input<typeof upsertCheckSchema>
export type ConfirmCheckInput = z.input<typeof confirmCheckSchema>
export type DeleteCheckInput = z.input<typeof deleteCheckSchema>
export type DeleteRoomInput = z.input<typeof deleteRoomSchema>
export type HideRoomInput = z.input<typeof hideRoomSchema>
export type RevertCheckInput = z.input<typeof revertCheckSchema>
export type JoinRoomInput = z.input<typeof joinRoomSchema>
export type AddExpenseInput = z.input<typeof addExpenseSchema>
export type UpdateExpenseInput = z.input<typeof updateExpenseSchema>
export type DeleteExpenseInput = z.input<typeof deleteExpenseSchema>
export type ReorderExpensesInput = z.input<typeof reorderExpensesSchema>
export type RecordSettlementInput = z.input<typeof recordSettlementSchema>
export type RecordSettlementsInput = z.input<typeof recordSettlementsSchema>
export type DeleteSettlementInput = z.input<typeof deleteSettlementSchema>
export type DeleteSettlementsInput = z.input<typeof deleteSettlementsSchema>
export type GetSettlementProofInput = z.input<typeof getSettlementProofSchema>
export type GetHouseRowBalancesInput = z.input<typeof getHouseRowBalancesSchema>
export type GetHouseReceiptPhotoInput = z.input<
  typeof getHouseReceiptPhotoSchema
>
export type CalibrateRoomFxInput = z.input<typeof calibrateRoomFxSchema>
export type ExpenseSplitInput = z.input<typeof expenseSplitSchema>
