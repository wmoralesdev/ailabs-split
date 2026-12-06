/**
 * One-off: delete bills that were opened and never used — DINNER rooms older
 * than 24h with no ticket, no expenses, no payments and nobody but the creator.
 *
 *   pnpm exec tsx scripts/cleanup-empty-bills.ts          # dry run: counts and samples
 *   pnpm exec tsx scripts/cleanup-empty-bills.ts --apply  # delete them
 */
import "dotenv/config"
import { PrismaPg } from "@prisma/adapter-pg"
import { Pool } from "pg"
import { PrismaClient } from "../src/generated/prisma/client"

const apply = process.argv.includes("--apply")
const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000)

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
})
const prisma = new PrismaClient({ adapter: new PrismaPg(pool) })

const candidates = await prisma.room.findMany({
  where: {
    kind: "DINNER",
    createdAt: { lt: cutoff },
    checks: { none: {} },
    expenses: { none: {} },
    settlements: { none: {} },
  },
  select: {
    id: true,
    code: true,
    name: true,
    createdAt: true,
    _count: { select: { members: true } },
  },
  orderBy: { createdAt: "asc" },
})
const empty = candidates.filter((room) => room._count.members <= 1)

console.log(
  `${empty.length} empty bills older than ${cutoff.toISOString()}` +
    (apply ? "" : " (dry run, pass --apply to delete)")
)
for (const room of empty.slice(0, 20)) {
  console.log(`  ${room.code}  ${room.createdAt.toISOString()}  ${room.name}`)
}
if (empty.length > 20) console.log(`  … and ${empty.length - 20} more`)

if (apply && empty.length > 0) {
  // Members, invites and hides cascade with the room.
  const result = await prisma.room.deleteMany({
    where: { id: { in: empty.map((room) => room.id) } },
  })
  console.log(`Deleted ${result.count} bills`)
}

await prisma.$disconnect()
await pool.end()
