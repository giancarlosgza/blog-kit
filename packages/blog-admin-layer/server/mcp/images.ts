import type { Buffer } from 'node:buffer'

/**
 * What the images an agent adds must be. The type is read from the file's first bytes, never from
 * a declared type or a file name. The re-encoding itself is in `imageProcessor.ts`, kept apart so
 * the native `sharp` module loads only when an image is actually added.
 */

export const UPLOAD_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const
export type UploadImageType = typeof UPLOAD_IMAGE_TYPES[number]

export const IMAGE_LIMITS = {
  /** Longest side of a stored image, as the editor's browser-side compression. */
  maxSide: 1920,
  /** Decoded pixels accepted (about 8000 x 5000), so a small file cannot expand into gigabytes. */
  maxPixels: 40_000_000,
  /** WebP quality, as the editor's `initialQuality` (0.82). */
  quality: 82
} as const

export interface IProcessedImage {
  data: Buffer
  contentType: 'image/webp'
  width: number
  height: number
}

/** Image processing as the upload tool sees it, injected so its tests can run without decoding. */
export type ImageProcessor = (data: Buffer) => Promise<IProcessedImage>

/** JPEG, PNG or WebP from the magic bytes; null for anything else (SVG, GIF, HTML, truncated files). */
export function detectImageType(data: Buffer): UploadImageType | null {
  if (data.length >= 3 && data[0] === 0xFF && data[1] === 0xD8 && data[2] === 0xFF)
    return 'image/jpeg'
  if (data.length >= 8 && data.subarray(0, 8).equals(Uint8Array.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])))
    return 'image/png'
  if (data.length >= 12 && data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP')
    return 'image/webp'
  return null
}
