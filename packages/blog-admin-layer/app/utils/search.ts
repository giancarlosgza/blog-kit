/** Lowercases the text and strips its accents, so "Café" and "cafe" compare equal. */
function normalizeText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
}

/** Whether the text contains every word of the query. An empty query matches everything. */
export function matchesSearch(text: string, query: string | null | undefined): boolean {
  const target = normalizeText(text)
  return normalizeText(query ?? '')
    .split(/\s+/)
    .every(word => target.includes(word))
}

/** The caption of a list: "Showing 4 tags" or "Showing 1 of 4 tags". Undefined when nothing shows. */
export function formatListCaption(itemLabel: string, visible: number, loaded: number): string | undefined {
  if (!visible)
    return undefined
  const label = loaded === 1 ? itemLabel.replace(/s$/, '') : itemLabel
  const total = `${loaded.toLocaleString('en-US')} ${label}`
  return visible < loaded ? `Showing ${visible.toLocaleString('en-US')} of ${total}` : `Showing ${total}`
}
