import type { ImageGenerateInput } from '@phaneris/session-tools-core'

export type ImageRegion = NonNullable<ImageGenerateInput['editRegion']>

// Bound full-resolution allocations even on a compressed, session-owned image.
const limits = { limitInputPixels: 16_777_216, failOn: 'error' as const }

export function validateRegion({ x, y, width, height }: ImageRegion): void {
  if (![x, y, width, height].every(Number.isFinite) || x < 0 || y < 0 || width <= 0 || height <= 0
    || x + width > 100 + 1e-8 || y + height > 100 + 1e-8) {
    throw new Error('Choose a non-empty rectangle inside the image. Coordinates are percentages.')
  }
}

/** Only normalized coordinates travel through chat. Build the mask from the immutable source.
 * Keep an exact copy of every pixel outside the selection, even if the provider ignores its mask. */
export async function prepareImageRegion(input: Buffer, region: ImageRegion, options?: { mask: boolean }) {
  validateRegion(region)
  const sharp = (await import('sharp')).default
  const { data: image, info: { width, height } } = await sharp(input, limits)
    .autoOrient().toColourspace('srgb').ensureAlpha().png().toBuffer({ resolveWithObject: true })
  const left = Math.max(0, Math.floor(region.x * width / 100 + 1e-8))
  const top = Math.max(0, Math.floor(region.y * height / 100 + 1e-8))
  const right = Math.min(width, Math.ceil((region.x + region.width) * width / 100 - 1e-8))
  const bottom = Math.min(height, Math.ceil((region.y + region.height) * height / 100 - 1e-8))
  if (right <= left || bottom <= top) throw new Error('The selected region is too small.')
  const raw = { width, height, channels: 4 as const }
  let mask: Buffer | undefined
  if (options?.mask !== false) {
    const alpha = Buffer.alloc(width * height * 4, 255)
    for (let row = top; row < bottom; row++) {
      alpha.fill(0, (row * width + left) * 4, (row * width + right) * 4)
    }
    mask = await sharp(alpha, { raw }).png().toBuffer()
  }
  if (image.length >= 50 * 1024 * 1024 || (mask && mask.length >= 4 * 1024 * 1024)) throw new Error('The image or mask is too large for editing.')

  async function apply(output: Buffer) {
    const edit = sharp(output, limits).autoOrient()
    const dimensions = await edit.metadata()
    const actual = dimensions.autoOrient ?? dimensions
    if (Math.abs((actual.width * height) / (actual.height * width) - 1) > 0.05) {
      throw new Error('The edited image changed aspect ratio. The original was preserved.')
    }
    const pixels = await sharp(image, limits).ensureAlpha().raw().toBuffer()
    const patch = await edit.resize(width, height, { fit: 'fill' })
      .extract({ left, top, width: right - left, height: bottom - top })
      .toColourspace('srgb').ensureAlpha().raw().toBuffer()
    const stride = (right - left) * 4
    for (let row = top; row < bottom; row++) {
      patch.copy(pixels, (row * width + left) * 4, (row - top) * stride, (row - top + 1) * stride)
    }
    return sharp(pixels, { raw }).png().toBuffer()
  }
  return { image, mask, apply, width, height }
}
