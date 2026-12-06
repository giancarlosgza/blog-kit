import type { WidgetDescriptor } from '@giancarlosgza/blog-core'

/**
 * Normalize widget props against the schema before they are embedded: numbers clamped,
 * enums/booleans validated, strings trimmed. Required blanks fall back to the default,
 * optional ones stay empty. Mirrors the blog's coerceProps so stored HTML is already clean.
 * Used by the editor's insert dialog and by the server for bodies that arrive over MCP.
 */
export function normalizeWidgetProps(descriptor: WidgetDescriptor, form: Record<string, unknown>): Record<string, unknown> {
  const props: Record<string, unknown> = {}

  for (const [key, schema] of Object.entries(descriptor.props)) {
    const value = form[key]

    switch (schema.type) {
      case 'number': {
        const num = typeof value === 'number' ? value : Number(value)
        if (value === '' || value === null || !Number.isFinite(num)) {
          props[key] = schema.default
          break
        }
        let clamped = num
        if (typeof schema.min === 'number')
          clamped = Math.max(schema.min, clamped)
        if (typeof schema.max === 'number')
          clamped = Math.min(schema.max, clamped)
        props[key] = clamped
        break
      }
      case 'boolean':
        props[key] = typeof value === 'boolean' ? value : Boolean(schema.default)
        break
      case 'enum': {
        const allowed = (schema.options ?? []).map(option => option.value)
        props[key] = typeof value === 'string' && allowed.includes(value) ? value : schema.default
        break
      }
      default: {
        const text = typeof value === 'string' ? value.trim() : ''
        props[key] = text || (schema.required ? schema.default : '')
      }
    }
  }

  return props
}
