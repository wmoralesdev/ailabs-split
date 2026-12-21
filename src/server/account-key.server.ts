import { createHash } from "node:crypto"

/**
 * A stable stand-in for an account, so a client can tell that two seats in
 * different rooms are the same person without ever seeing the account id.
 */
export function accountKey(userId: string): string {
  return createHash("sha256")
    .update(`split:account:${userId}`)
    .digest("hex")
    .slice(0, 24)
}
