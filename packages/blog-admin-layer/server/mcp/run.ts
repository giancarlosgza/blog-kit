import { McpToolError } from './tools'

/** A tool result in the shape the MCP SDK expects (its result type is open-ended). */
export interface IMcpToolResult {
  [key: string]: unknown
  content: { type: 'text', text: string }[]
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

/** Runs one tool call: JSON result on success, a readable `isError` result on failure, and an audit line either way. */
export async function runTool(
  entry: Pick<IMcpAuditEntry, 'tool' | 'uid' | 'grantId'>,
  task: () => unknown,
  audit: (entry: IMcpAuditEntry) => void
): Promise<IMcpToolResult> {
  try {
    const result = await task()
    const slug = (result as { slug?: unknown } | null)?.slug
    audit({ ...entry, ok: true, ...(typeof slug === 'string' ? { slug } : {}) })
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] }
  } catch (error) {
    const message = toolErrorMessage(error)
    audit({ ...entry, ok: false, error: message ?? String((error as Error)?.message ?? error) })
    return { isError: true, content: [{ type: 'text', text: message ?? 'The tool failed with an internal error. Try again later.' }] }
  }
}
