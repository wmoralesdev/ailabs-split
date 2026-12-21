/** Query keys for everything Home lists. Room writes mark these stale. */
export const homeKeys = {
  rooms: ["my-rooms"] as const,
  settleLines: ["settle-lines"] as const,
  hiddenCodes: ["hidden-room-codes"] as const,
  displayName: ["display-name"] as const,
  houseBalances: ["house-row-balances"] as const,
}
