import type { Buffer } from 'node:buffer'
import type { Metadata } from 'sharp'
import type { IProcessedImage, UploadImageType } from './images'
import sharp from 'sharp'
import { detectImageType, IMAGE_LIMITS } from './images'
import { McpToolError } from './tools'

/**
 * Re-encodes an image an agent adds: decoded and written again as WebP, which drops metadata
 * (EXIF, location) and anything appended to or hidden in the original file.
 */

const SHARP_FORMATS: Record<UploadImageType, string> = {
  'image/jpeg': 'jpeg',
  'image/png': 'png',
  'image/webp': 'webp'
}

/**
 * Decodes the image (refusing what sharp cannot read or what decodes to more than `maxPixels`),
 * turns it upright, fits it within `maxSide` without enlarging it, and writes it as WebP with no
 * metadata (sharp keeps none unless asked to).
 */
export async function processImage(data: Buffer, limits: { maxPixels?: number, maxSide?: number } = {}): Promise<IProcessedImage> {
  const type = detectImageType(data)
  if (!type)
    throw new McpToolError('The file is not a JPEG, PNG or WebP image.')
  const maxPixels = limits.maxPixels ?? IMAGE_LIMITS.maxPixels
  const maxSide = limits.maxSide ?? IMAGE_LIMITS.maxSide

  // `animated: false` keeps the first frame of an animated WebP
  const options = { limitInputPixels: maxPixels, failOn: 'error', animated: false } as const
  const tooLarge = () => new McpToolError(`The image is too large: at most ${maxPixels.toLocaleString('en-US')} pixels.`)
  let metadata: Metadata
  try {
    // Reads the header only; sharp refuses dimensions over `limitInputPixels` here already
    metadata = await sharp(data, options).metadata()
  } catch (error) {
    if (/pixel limit/i.test((error as Error)?.message ?? ''))
      throw tooLarge()
    throw new McpToolError('The image could not be read: the file is damaged or not a real image.')
  }
  // The decoder must agree with the magic bytes, so a file cannot pass as one type and decode as another
  if (metadata.format !== SHARP_FORMATS[type])
    throw new McpToolError('The file is not a JPEG, PNG or WebP image.')
  if (!metadata.width || !metadata.height || metadata.width * metadata.height > maxPixels)
    throw tooLarge()

  try {
    const { data: output, info } = await sharp(data, options)
      .autoOrient()
      .resize({ width: maxSide, height: maxSide, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: IMAGE_LIMITS.quality })
      .toBuffer({ resolveWithObject: true })
    return { data: output, contentType: 'image/webp', width: info.width, height: info.height }
  } catch {
    throw new McpToolError('The image could not be converted: the file is damaged or too large.')
  }
}
