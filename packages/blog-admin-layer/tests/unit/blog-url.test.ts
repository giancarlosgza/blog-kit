import { describe, expect, it } from 'vitest'
import { splitBlogUrl } from '#admin/shared/utils/blog-url'

describe('splitBlogUrl', () => {
  it('has no base path for a blog at the root', () => {
    expect(splitBlogUrl('https://blog.example.com')).toEqual({ origin: 'https://blog.example.com', basePath: '' })
    expect(splitBlogUrl('https://blog.example.com/')).toEqual({ origin: 'https://blog.example.com', basePath: '' })
  })

  it('reads the base path of an embedded blog', () => {
    expect(splitBlogUrl('https://example.com/blog/')).toEqual({ origin: 'https://example.com', basePath: '/blog' })
    expect(splitBlogUrl('http://localhost:3031/en/news')).toEqual({ origin: 'http://localhost:3031', basePath: '/en/news' })
  })

  it('is empty without a valid URL', () => {
    for (const url of ['', undefined, 'not a url'])
      expect(splitBlogUrl(url)).toEqual({ origin: '', basePath: '' })
  })
})
