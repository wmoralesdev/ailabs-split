import { PrismaPg } from "@prisma/adapter-pg"
import { Pool } from "pg"

import { PrismaClient } from "@/generated/prisma/client"

const globalForPrisma = globalThis as typeof globalThis & {
  prisma?: PrismaClient
  pgPool?: Pool
}

/**
 * Keep the pool small for serverless (Vercel) + Neon (reached through the pooler).
 * Many concurrent Pool instances exhaust Neon connection limits and cost.
 */
function createPool(connectionString: string): Pool {
  const isNeon = connectionString.includes("neon.tech")
  const wantsSsl =
    connectionString.includes("sslmode=require") ||
    isNeon ||
    connectionString.includes("prisma.io")

  return new Pool({
    connectionString,
    // A room join plus pay profiles; override with PG_POOL_MAX.
    max: Number.parseInt(process.env.PG_POOL_MAX ?? "3", 10) || 3,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
    allowExitOnIdle: true,
    ssl: wantsSsl ? { rejectUnauthorized: isNeon } : undefined,
  })
}

function createPrismaClient() {
  const connectionString = process.env.DATABASE_URL
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set")
  }

  const pool = globalForPrisma.pgPool ?? createPool(connectionString)
  globalForPrisma.pgPool = pool

  const adapter = new PrismaPg(pool)
  return new PrismaClient({
    adapter,
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  })
}

function getPrisma(): PrismaClient {
  if (!globalForPrisma.prisma) {
    globalForPrisma.prisma = createPrismaClient()
  }
  return globalForPrisma.prisma
}

/** Lazily constructed so importing server modules does not require DATABASE_URL. */
export const prisma: PrismaClient = new Proxy({} as PrismaClient, {
  get(_target, prop, receiver) {
    const client = getPrisma()
    const value = Reflect.get(client, prop, receiver)
    return typeof value === "function" ? value.bind(client) : value
  },
})
