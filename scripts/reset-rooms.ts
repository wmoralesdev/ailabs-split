/**
 * One-off: delete every room except the ones named by code, with everything
 * inside them (seats, expenses, tickets, payments, recurring charges, invites,
 * hides). Account-level rows stay: pay profiles, contacts, email preferences.
 *
 *   pnpm exec tsx scripts/reset-rooms.ts --keep URV85LM          # dry run
 *   pnpm exec tsx scripts/reset-rooms.ts --keep URV85LM --apply  # delete
 */
import "dotenv/config"
import { PrismaPg } from "@prisma/adapter-pg"
import { Pool } from "pg"
import { PrismaClient } from "../src/generated/prisma/client"

const args = process.argv.slice(2)
const apply = args.includes("--apply")
const keepIndex = args.indexOf("--keep")
const keep = (keepIndex >= 0 ? (args[keepIndex + 1] ?? "") : "")
  .split(",")
  .map((code) => code.trim().toUpperCase())
  .filter(Boolean)

if (keep.length === 0) {
  console.error("Pass --keep CODE[,CODE] so a reset never wipes everything.")
  process.exit(1)
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
})
const prisma = new PrismaClient({ adapter: new PrismaPg(pool) })

const kept = await prisma.room.findMany({
  where: { code: { in: keep } },
  select: {
    code: true,
    name: true,
    kind: true,
    _count: { select: { members: true, expenses: true, settlements: true } },
  },
})
const missing = keep.filter((code) => !kept.some((room) => room.code === code))
if (missing.length > 0) {
  console.error(`Not found: ${missing.join(", ")}. Nothing done.`)
  process.exit(1)
}

const doomed = await prisma.room.findMany({
  where: { code: { notIn: keep } },
  select: { id: true, code: true, name: true, kind: true, createdAt: true },
  orderBy: { createdAt: "asc" },
})
const ids = doomed.map((room) => room.id)
const where = { roomId: { in: ids } }
const [members, expenses, checks, settlements, templates, invites, hides] =
  await Promise.all([
    prisma.member.count({ where }),
    prisma.expense.count({ where }),
    prisma.check.count({ where }),
    prisma.settlement.count({ where }),
    prisma.recurringTemplate.count({ where }),
    prisma.invite.count({ where }),
    prisma.roomHide.count({ where }),
  ])

console.log("Keep:")
for (const room of kept) {
  console.log(
    `  ${room.code}  ${room.kind.padEnd(9)}  ${room.name}  (${room._count.members} seats, ${room._count.expenses} expenses, ${room._count.settlements} payments)`
  )
}
const byKind = new Map<string, number>()
for (const room of doomed) {
  byKind.set(room.kind, (byKind.get(room.kind) ?? 0) + 1)
}
console.log(
  `\nDelete: ${doomed.length} rooms (${[...byKind].map(([kind, n]) => `${n} ${kind}`).join(", ")})`
)
console.log(
  `  with ${members} seats, ${expenses} expenses, ${checks} tickets, ${settlements} payments, ${templates} recurring charges, ${invites} invites, ${hides} hides`
)
for (const room of doomed.slice(-15)) {
  console.log(
    `  ${room.code}  ${room.kind.padEnd(9)}  ${room.createdAt.toISOString().slice(0, 10)}  ${room.name}`
  )
}
if (doomed.length > 15) console.log(`  … and ${doomed.length - 15} older`)

if (!apply) {
  console.log("\nDry run. Pass --apply to delete.")
} else {
  // Same order as deleteRoom: expenses and payments point at seats with
  // RESTRICT, so they go before the seats.
  await prisma.$transaction(
    async (tx) => {
      await tx.check.deleteMany({ where })
      await tx.expense.deleteMany({ where })
      await tx.settlement.deleteMany({ where })
      await tx.recurringTemplate.deleteMany({ where })
      await tx.member.deleteMany({ where })
      await tx.room.deleteMany({ where: { id: { in: ids } } })
    },
    { timeout: 60_000 }
  )
  console.log(`\nDeleted ${doomed.length} rooms.`)
}

await prisma.$disconnect()
await pool.end()
