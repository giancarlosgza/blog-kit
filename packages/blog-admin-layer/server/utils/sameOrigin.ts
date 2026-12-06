import type { H3Event } from 'h3'

/** The admin's own URL: the site config (`NUXT_SITE_URL`), else `public.siteUrl`. */
export function adminSiteUrl(event: H3Event): string {
  return getSiteConfig(event).url || (useRuntimeConfig(event).public.siteUrl as string) || ''
}

/** Whether `origin` is the admin's own origin; any origin passes in dev. */
export function isAdminOrigin(origin: string, siteUrl = ''): boolean {
  if (import.meta.dev)
    return true
  try {
    return new URL(siteUrl).origin === origin
  } catch {
    return false
  }
}

/**
 * Rejects requests from other origins before any auth check. Browsers omit `Origin` on same-origin
 * GETs and SSR `$fetch`, so absence passes unless `required` (state-changing calls from a page
 * always carry it).
 */
export function assertSameOrigin(event: H3Event, required = false): void {
  const origin = getHeader(event, 'origin')
  if (!origin && !required)
    return
  if (!origin || !isAdminOrigin(origin, adminSiteUrl(event)))
    throw createError({ statusCode: 403, statusMessage: 'Forbidden' })
}
