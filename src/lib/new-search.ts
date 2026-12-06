export type NewSearch = {
  tab?: "create" | "join"
  code?: string
  kind?: "house"
}

/** `?tab`, `?code` and `?kind` as the New tab reads them; Home forwards old links here. */
export function parseNewSearch(search: Record<string, unknown>): NewSearch {
  const tabRaw = typeof search.tab === "string" ? search.tab.toLowerCase() : ""
  const codeRaw =
    typeof search.code === "string" ? search.code.trim().toUpperCase() : ""
  const kindRaw =
    typeof search.kind === "string" ? search.kind.toLowerCase() : ""
  return {
    tab:
      tabRaw === "join" || codeRaw
        ? "join"
        : tabRaw === "create"
          ? "create"
          : undefined,
    code: codeRaw || undefined,
    kind: kindRaw === "house" ? "house" : undefined,
  }
}
