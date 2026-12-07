import { Buffer } from 'node:buffer'
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { processImage } from '#admin/server/mcp/imageProcessor'
import { detectImageType, IMAGE_LIMITS } from '#admin/server/mcp/images'
import { McpToolError } from '#admin/server/mcp/tools'

function canvas(width: number, height: number) {
  return sharp({ create: { width, height, channels: 3, background: '#336699' } })
}

const jpeg = (width = 40, height = 30) => canvas(width, height).jpeg().toBuffer()
const png = (width = 40, height = 30) => canvas(width, height).png().toBuffer()
const webp = (width = 40, height = 30) => canvas(width, height).webp().toBuffer()
const gif = () => canvas(40, 30).gif().toBuffer()

const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>alert(1)</script></svg>')
const HTML = Buffer.from('<!doctype html><html><body><img src=x onerror=alert(1)></body></html>')

async function expectRefusal(promise: Promise<unknown>, pattern: RegExp) {
  const error = await promise.then(() => null, caught => caught)
  expect(error).toBeInstanceOf(McpToolError)
  expect((error as Error).message).toMatch(pattern)
}

describe('detectImageType', () => {
  it('reads JPEG, PNG and WebP from their magic bytes', async () => {
    expect(detectImageType(await jpeg())).toBe('image/jpeg')
    expect(detectImageType(await png())).toBe('image/png')
    expect(detectImageType(await webp())).toBe('image/webp')
  })

  it('refuses SVG, GIF, HTML, text and truncated or empty files', async () => {
    expect(detectImageType(SVG)).toBeNull()
    expect(detectImageType(await gif())).toBeNull()
    expect(detectImageType(HTML)).toBeNull()
    expect(detectImageType(Buffer.from('just some text'))).toBeNull()
    expect(detectImageType(Buffer.alloc(0))).toBeNull()
    expect(detectImageType((await png()).subarray(0, 6))).toBeNull()
    expect(detectImageType(Buffer.from('RIFF'))).toBeNull()
    // A RIFF container that is not WebP (a WAV file)
    expect(detectImageType(Buffer.from('RIFF\x24\x00\x00\x00WAVEfmt ', 'latin1'))).toBeNull()
  })

  it('ignores what a file claims to be: an SVG behind a data URL prefix is still text', () => {
    expect(detectImageType(Buffer.from(`data:image/png;base64,${SVG.toString('base64')}`))).toBeNull()
  })
})

describe('processImage', () => {
  it('re-encodes JPEG, PNG and WebP to WebP without enlarging small images', async () => {
    for (const input of [await jpeg(), await png(), await webp()]) {
      const output = await processImage(input)
      expect(output.contentType).toBe('image/webp')
      expect(detectImageType(output.data)).toBe('image/webp')
      expect({ width: output.width, height: output.height }).toEqual({ width: 40, height: 30 })
      const metadata = await sharp(output.data).metadata()
      expect(metadata.format).toBe('webp')
      expect({ width: metadata.width, height: metadata.height }).toEqual({ width: 40, height: 30 })
    }
  })

  it('fits the longest side within 1920 px', async () => {
    const wide = await processImage(await png(3000, 1000))
    expect({ width: wide.width, height: wide.height }).toEqual({ width: IMAGE_LIMITS.maxSide, height: 640 })
    const tall = await processImage(await jpeg(500, 2400))
    expect({ width: tall.width, height: tall.height }).toEqual({ width: 400, height: IMAGE_LIMITS.maxSide })
    expect((await sharp(tall.data).metadata()).height).toBe(IMAGE_LIMITS.maxSide)
  })

  it('strips EXIF, XMP and ICC metadata and applies the EXIF orientation', async () => {
    const tagged = await canvas(60, 20)
      .jpeg()
      .withExif({ IFD0: { ImageDescription: 'Taken at home', Copyright: 'Someone' } })
      .withMetadata({ orientation: 6 })
      .toBuffer()
    const before = await sharp(tagged).metadata()
    expect(before.exif).toBeDefined()
    expect(before.orientation).toBe(6)

    const output = await processImage(tagged)
    const after = await sharp(output.data).metadata()
    expect(after.exif).toBeUndefined()
    expect(after.xmp).toBeUndefined()
    expect(after.icc).toBeUndefined()
    expect(after.orientation).toBeUndefined()
    expect(output.data.includes(Buffer.from('Taken at home'))).toBe(false)
    // Orientation 6 is a quarter turn: the stored image is upright
    expect({ width: output.width, height: output.height }).toEqual({ width: 20, height: 60 })
  })

  it('refuses images over the pixel limit before decoding them', async () => {
    await expectRefusal(processImage(await png(200, 200), { maxPixels: 10_000 }), /too large: at most 10,000 pixels/)
    await expectRefusal(processImage(await jpeg(200, 200), { maxPixels: 39_999 }), /too large/)
    // At the limit it passes
    expect((await processImage(await png(100, 100), { maxPixels: 10_000 })).width).toBe(100)
  })

  it('refuses what is not a JPEG, PNG or WebP image', async () => {
    await expectRefusal(processImage(SVG), /not a JPEG, PNG or WebP/)
    await expectRefusal(processImage(await gif()), /not a JPEG, PNG or WebP/)
    await expectRefusal(processImage(HTML), /not a JPEG, PNG or WebP/)
  })

  it('refuses damaged files and files whose bytes only start like an image', async () => {
    const full = await jpeg(400, 300)
    await expectRefusal(processImage(full.subarray(0, 40)), /could not be (?:read|converted)/)
    // A PNG signature in front of HTML
    const polyglot = Buffer.concat([(await png()).subarray(0, 8), HTML])
    await expectRefusal(processImage(polyglot), /could not be (?:read|converted)/)
  })
})
