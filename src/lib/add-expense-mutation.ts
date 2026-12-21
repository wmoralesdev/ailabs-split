import type { QueryClient } from "@tanstack/react-query"

import { roomKeys } from "@/lib/room-query"
import { staleHomeLists } from "@/lib/room-updates"
import { equalSplitCents, partsSplitCents } from "@/lib/settle"
import type { CheckPayloadInput, SplitMode } from "@/lib/schemas"
import { addExpense } from "@/server/rooms"
import type { ExpenseDto, RoomDto } from "@/server/rooms"

export const ADD_EXPENSE_MUTATION_KEY = ["addExpense"] as const

export type AddExpenseMutationVars = {
  clientId: string
  code: string
  title: string
  category?: string
  amountCents: number
  currency?: string
  paidById: string
  splitMode: SplitMode
  isPersonal: boolean
  splits: Array<{ memberId: string; weight?: number; amountCents?: number }>
  /** Split item by item; splits already hold each person's total. */
  itemized?: CheckPayloadInput
}

type OptimisticContext = {
  clientId: string
  code: string
  previous: RoomDto | undefined
}

function memberName(room: RoomDto, memberId: string): string {
  return (
    room.members.find((member) => member.id === memberId)?.name ?? "Unknown"
  )
}

function buildOptimisticShares(
  room: RoomDto,
  vars: AddExpenseMutationVars
): ExpenseDto["shares"] {
  if (vars.isPersonal) {
    return [
      {
        memberId: vars.paidById,
        memberName: memberName(room, vars.paidById),
        amountCents: vars.amountCents,
        weight: null,
      },
    ]
  }

  if (vars.splitMode === "PARTS") {
    return partsSplitCents(
      vars.amountCents,
      vars.splits.map((split) => ({
        memberId: split.memberId,
        weight: split.weight ?? 0,
      }))
    ).map((part) => ({
      memberId: part.memberId,
      memberName: memberName(room, part.memberId),
      amountCents: part.amountCents,
      weight: part.weight,
    }))
  }

  if (vars.splitMode === "AMOUNT") {
    return vars.splits.map((split) => ({
      memberId: split.memberId,
      memberName: memberName(room, split.memberId),
      amountCents: split.amountCents ?? 0,
      weight: null,
    }))
  }

  return equalSplitCents(
    vars.amountCents,
    vars.splits.map((split) => split.memberId)
  ).map((share) => ({
    memberId: share.memberId,
    memberName: memberName(room, share.memberId),
    amountCents: share.amountCents,
    weight: null,
  }))
}

export function buildOptimisticExpense(
  room: RoomDto,
  vars: AddExpenseMutationVars
): ExpenseDto {
  const splitMode = vars.isPersonal ? "EQUAL" : vars.splitMode
  return {
    id: vars.clientId,
    title: vars.title,
    amountCents: vars.amountCents,
    category: vars.category ?? null,
    currency: vars.currency ?? room.currency,
    splitMode,
    isPersonal: vars.isPersonal,
    redacted: false,
    paidById: vars.paidById,
    paidByName: memberName(room, vars.paidById),
    createdAt: new Date().toISOString(),
    periodMonth: null,
    paidOn: null,
    createdByMemberId: null,
    hasReceipt: false,
    shares: buildOptimisticShares(room, vars),
  }
}

function patchRoom(
  queryClient: QueryClient,
  code: string,
  updater: (room: RoomDto) => RoomDto
): RoomDto | undefined {
  const queryKey = roomKeys.room(code)
  const previous = queryClient.getQueryData<RoomDto>(queryKey)
  if (!previous) return previous
  queryClient.setQueryData(queryKey, updater(previous))
  return previous
}

/** Register defaults so paused mutations can resume after reload. */
export function registerAddExpenseMutationDefaults(
  queryClient: QueryClient
): void {
  queryClient.setMutationDefaults(ADD_EXPENSE_MUTATION_KEY, {
    mutationFn: (vars: AddExpenseMutationVars) => {
      const { clientId: _clientId, ...input } = vars
      return addExpense({ data: input })
    },
    scope: { id: "addExpense" },
    retry: 3,
    networkMode: "online",
    onMutate: async (vars): Promise<OptimisticContext> => {
      const queryKey = roomKeys.room(vars.code)
      await queryClient.cancelQueries({ queryKey })

      const room = queryClient.getQueryData<RoomDto>(queryKey)
      if (!room) {
        return { clientId: vars.clientId, code: vars.code, previous: undefined }
      }

      const optimistic = buildOptimisticExpense(room, vars)
      queryClient.setQueryData(queryKey, {
        ...room,
        expenses: [
          optimistic,
          ...room.expenses.filter((expense) => expense.id !== vars.clientId),
        ],
      })

      return { clientId: vars.clientId, code: vars.code, previous: room }
    },
    onSuccess: async (result, vars) => {
      patchRoom(queryClient, vars.code, (current) => ({
        ...current,
        expenses: [
          result,
          ...current.expenses.filter(
            (expense) =>
              expense.id !== vars.clientId && expense.id !== result.id
          ),
        ],
      }))
      staleHomeLists(queryClient)
      const pendingOthers = queryClient
        .getMutationCache()
        .findAll({
          mutationKey: ADD_EXPENSE_MUTATION_KEY,
          status: "pending",
        })
        .some((mutation) => {
          const pending = mutation.state.variables as
            AddExpenseMutationVars | undefined
          return pending != null && pending.clientId !== vars.clientId
        })
      if (pendingOthers) return
      await queryClient.invalidateQueries({
        queryKey: roomKeys.room(vars.code),
      })
    },
    onError: (_error, vars, onMutateResult) => {
      const previous = onMutateResult?.previous
      if (previous) {
        queryClient.setQueryData(roomKeys.room(vars.code), previous)
        return
      }
      patchRoom(queryClient, vars.code, (current) => ({
        ...current,
        expenses: current.expenses.filter(
          (expense) => expense.id !== vars.clientId
        ),
      }))
    },
  })
}
