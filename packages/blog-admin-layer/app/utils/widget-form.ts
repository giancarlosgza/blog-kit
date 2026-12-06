import type { WidgetPropSchema } from '@giancarlosgza/blog-core'

export interface IWidgetPreview {
  label: string
  swatches: string[]
  gradient?: string
  sample?: { color: string, background: string }
}

const HEX_PATTERN = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i

/** Expand #rgb/#rgba/#rrggbbaa to the opaque #rrggbb `<input type="color">` requires; `null` otherwise. */
export function toPickerHex(value: unknown): string | null {
  if (typeof value !== 'string')
    return null

  const hex = value.trim().toLowerCase()
  if (!HEX_PATTERN.test(hex))
    return null

  const digits = hex.slice(1)
  if (digits.length <= 4)
    return `#${digits.slice(0, 3).split('').map(digit => digit + digit).join('')}`
  return `#${digits.slice(0, 6)}`
}

export function rgbToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map(channel => Math.round(Math.min(255, Math.max(0, channel))).toString(16).padStart(2, '0')).join('')}`
}

/** Hint shown under number inputs so the bounds are visible, not only enforced. */
export function numberRangeHint(schema: WidgetPropSchema): string | null {
  const hasMin = typeof schema.min === 'number'
  const hasMax = typeof schema.max === 'number'
  if (hasMin && hasMax)
    return `Between ${schema.min} and ${schema.max}.`
  if (hasMin)
    return `At least ${schema.min}.`
  if (hasMax)
    return `At most ${schema.max}.`
  return null
}
