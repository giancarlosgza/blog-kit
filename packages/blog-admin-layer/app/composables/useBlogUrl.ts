import { splitBlogUrl } from '#admin/shared/utils/blog-url'

/** Public blog URL (`NUXT_BLOG_URL`, copied into `runtimeConfig.public.blogUrl`; no trailing slash), the same without the scheme for display, and its base path. */
export function useBlogUrl() {
  const blogUrl = String(useRuntimeConfig().public.blogUrl || '').replace(/\/+$/, '')
  const blogHost = blogUrl.replace(/^https?:\/\//, '')
  const { basePath } = splitBlogUrl(blogUrl)
  return { blogUrl, blogHost, basePath }
}
