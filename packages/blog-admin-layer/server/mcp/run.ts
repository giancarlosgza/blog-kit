import { McpToolError } from './tools'

/** The content blocks the tools return: JSON as text, and images for `get_media`. */
export type McpContent = { type: 'text', text: string } | { type: 'image', data: string, mimeType: string }

/** A tool result in the shape the MCP SDK expects (its result type is open-ended). */
export interface IMcpToolResult {
  [key: string]: unknown
  content: McpContent[]
  isError?: boolean
}

export interface IMcpAuditEntry {
  tool: string
  uid: string
  grantId: string
  ok: boolean
  slug?: string
  error?: string
}

/**
 * What the agent is told when a tool fails. Refusals written for it (`McpToolError`) and the
 * workflow's own 4xx messages pass through; anything else is an internal fault and stays vague.
 */
export function toolErrorMessage(error: unknown): string | null {
  if (error instanceof McpToolError)
    return error.message
  const status = (error as { statusCode?: unknown } | null)?.statusCode
  const message = (error as { statusMessage?: unknown } | null)?.statusMessage
  if (typeof status === 'number' && status >= 400 && status < 500 && typeof message === 'string' && message)
    return `${message}.`
  return null
}

/**
 * Runs one tool call: JSON result on success (or the blocks `render` makes of it), a readable
 * `isError` result on failure, and an audit line either way. The audit line never holds the result.
 */
export async function runTool<T>(
  entry: Pick<IMcpAuditEntry, 'tool' | 'uid' | 'grantId'>,
  task: () => T | Promise<T>,
  audit: (entry: IMcpAuditEntry) => void,
  render?: (result: T) => McpContent[]
): Promise<IMcpToolResult> {
  try {
    const result = await task()
    const content = render ? render(result) : [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }]
    const slug = (result as { slug?: unknown } | null)?.slug
    audit({ ...entry, ok: true, ...(typeof slug === 'string' ? { slug } : {}) })
    return { content }
  } catch (error) {
    const message = toolErrorMessage(error)
    audit({ ...entry, ok: false, error: message ?? String((error as Error)?.message ?? error) })
    return { isError: true, content: [{ type: 'text', text: message ?? 'The tool failed with an internal error. Try again later.' }] }
  }
}
