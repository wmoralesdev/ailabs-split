import { createMiddleware } from "@tanstack/react-start"

export const SIGN_IN_REQUIRED = "Sign in to use Split"

/**
 * Every server function except the auth probes runs behind this: Split has
 * no anonymous use. Puts the account id on `context.userId`.
 */
export const signedIn = createMiddleware({ type: "function" }).server(
  async ({ next }) => {
    const { getAuthUserId } = await import("./auth-user.server")
    const userId = await getAuthUserId()
    if (!userId) throw new Error(SIGN_IN_REQUIRED)
    return next({ context: { userId } })
  }
)
