import { formatTimeAgo } from '@vueuse/core'

/** Admin date labels: relative, date only, and date with time. */
export function useAdminDateFormat() {
  function toDate(date: any): Date | null {
    if (!date) {
      return null
    }
    // Firestore Timestamp has toDate() method
    if (typeof date.toDate === 'function') {
      return date.toDate()
    }
    // Already a Date
    if (date instanceof Date) {
      return date
    }
    // Number (milliseconds)
    if (typeof date === 'number') {
      return new Date(date)
    }
    return null
  }

  function formatDate(date: any, fallback = '-'): string {
    const convertedDate = toDate(date)
    if (!convertedDate) {
      return fallback
    }
    return formatTimeAgo(convertedDate)
  }

  function formatTitleDate(date: any, locale = 'en-US'): string {
    const convertedDate = toDate(date)
    if (!convertedDate) {
      return ''
    }
    return convertedDate.toLocaleDateString(locale)
  }

  function formatDateTime(date: any, locale = 'en-US'): string {
    const convertedDate = toDate(date)
    if (!convertedDate) {
      return ''
    }
    return convertedDate.toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })
  }

  return {
    toDate,
    formatDate,
    formatTitleDate,
    formatDateTime
  }
}
