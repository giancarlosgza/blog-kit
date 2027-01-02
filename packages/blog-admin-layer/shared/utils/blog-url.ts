import { normalizeBasePath } from '@giancarlosgza/blog-core'

/** Origin and base path of the public blog URL: `https://example.com/blog` → `https://example.com` and `/blog`. */
export function splitBlogUrl(blogUrl: string | null | undefined): { origin: string, basePath: string } {
  try {
    const { origin, pathname } = new URL(blogUrl || '')
    return { origin, basePath: normalizeBasePath(pathname) }
  } catch {
    return { origin: '', basePath: '' }
  }
}
