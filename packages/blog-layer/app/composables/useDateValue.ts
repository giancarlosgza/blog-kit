import type { IFirestoreDateValue } from '@giancarlosgza/blog-core'
import { toDateMs } from '@giancarlosgza/blog-core'

/** Normalize Date, Firestore Timestamp, serialized timestamps, and strings to milliseconds. */
export function useDateValue() {
  const { locale, timeZone } = useAppConfig().blog

  function normalizeDateValue(value?: IFirestoreDateValue): number {
    return toDateMs(value) ?? 0
  }

  /** Format a Firestore-ish date value in the blog's time zone, so the server and every browser show the same date. */
  function formatDateValue(value?: IFirestoreDateValue, options?: Intl.DateTimeFormatOptions): string {
    const ms = normalizeDateValue(value)
    if (!ms)
      return ''

    return new Date(ms).toLocaleDateString(locale, {
      timeZone,
      ...(options ?? { year: 'numeric', month: 'long', day: 'numeric' })
    })
  }

  return {
    normalizeDateValue,
    formatDateValue
  }
}
