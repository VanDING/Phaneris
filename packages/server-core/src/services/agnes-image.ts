import { AGNES_AI } from '@phaneris/shared/config/image-generation'
import type { GenerateImageRequest } from './image-generation'
import { prepareImageRegion } from './image-region'

// https://www.agnes-ai.com/zh-Hans/docs/agnes-image-25-flash
const ratios = ['1:1', '3:4', '4:3', '16:9', '9:16', '2:3', '3:2', '21:9']
function ratioValue(ratio: string) {
  const [x, y] = ratio.split(/[:x]/).map(Number)
  return x! / y!
}

/** Agnes accepts both text and reference images as JSON on /images/generations.
 * A top-level response_format or a multipart /edits request is incompatible. */
export async function agnesImageRequest(request: GenerateImageRequest, source?: Buffer) {
  const prompt = request.prompt.trim()
  const model = request.model?.trim() || AGNES_AI.imageModel.id
  const size = !request.size || request.size === 'auto' ? '1K' : request.size
  let ratio = request.aspectRatio === 'auto' ? undefined : request.aspectRatio
  if (!prompt || prompt.length > 32_000) throw new Error('Provide an image prompt of up to 32,000 characters.')
  if (!model.startsWith('agnes-image-')) throw new Error('Select an Agnes image model or omit model to use the default.')
  if (!/^(?:[1-4]K|[1-9]\d{1,3}x[1-9]\d{1,3})$/.test(size)) throw new Error('Agnes supports 1K, 2K, 3K, 4K or pixel dimensions.')
  if (ratio && (!ratios.includes(ratio) || size.includes('x'))) throw new Error('Use a supported Agnes ratio with a 1K to 4K size tier.')
  if ((request.quality && request.quality !== 'auto') || (request.background && request.background !== 'auto')) {
    throw new Error('Agnes does not accept explicit quality or background controls.')
  }
  if (!request.referenceImage || !source) {
    if (request.editRegion) throw new Error('A region edit requires a reference image.')
    return { body: { model, prompt, size, ...(ratio && { ratio }), return_base64: true } }
  }
  if (request.editRegion && request.outputFormat && request.outputFormat !== 'png') {
    throw new Error('Region edits require lossless PNG output.')
  }
  const selection = request.editRegion && await prepareImageRegion(source, request.editRegion, { mask: false })
  if (!size.includes('x') && !ratio) {
    const original = selection ?? (await (await import('sharp')).default(source, { limitInputPixels: 16_777_216 }).metadata()).autoOrient
    const aspect = original.width / original.height
    const distance = (r: string) => Math.abs(Math.log(ratioValue(r) / aspect))
    ratio = ratios.reduce((best, r) => distance(r) < distance(best) ? r : best)
  }
  // Refuse incompatible pixel sizes and tier ratios before the paid request.
  if (selection && Math.abs(ratioValue(ratio ?? size) * selection.height / selection.width - 1) > 0.05) {
    throw new Error('Agnes cannot preserve the aspect ratio of this selection. Omit the size and ratio or choose another image connection.')
  }
  const data = selection ? selection.image.toString('base64') : request.referenceImage.data
  const mime = selection ? 'image/png' : request.referenceImage.mimeType
  const body = {
    model, size, ...(ratio && { ratio }),
    prompt: selection
      ? `Preserve framing. Only edit this rectangle in percent from the top left: ${JSON.stringify(request.editRegion)}. ${prompt}`
      : prompt,
    extra_body: { image: [`data:${mime};base64,${data}`], response_format: 'b64_json' },
  }
  return { body, selection }
}
