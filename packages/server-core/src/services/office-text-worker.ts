import { readFile, stat } from 'node:fs/promises'
import { extname } from 'node:path'
import { parentPort, workerData } from 'node:worker_threads'
import { toMarkdown as doc } from '@mdgate/doc'
import { toMarkdown as docx } from '@mdgate/docx'
import { toMarkdown as odf } from '@mdgate/odf'
import { toMarkdown as ppt } from '@mdgate/ppt'
import { toMarkdown as pptx } from '@mdgate/pptx'
import { toMarkdown as xlsx } from '@mdgate/xlsx'

const converters = new Map([
  ['.doc', doc], ['.docx', docx], ['.ppt', ppt], ['.pptx', pptx],
  ['.xls', xlsx], ['.xlsx', xlsx], ['.xlsm', xlsx],
  ['.odt', odf], ['.ods', odf], ['.odp', odf],
])
const maxBytes = 50 * 1024 * 1024

async function extract(path: string): Promise<string> {
  const extension = extname(path).toLowerCase()
  const convert = converters.get(extension)
  if (!convert) throw new Error('Unsupported file format for Office text extraction: ' + extension)
  if ((await stat(path)).size > maxBytes) throw new Error('Office text extraction is limited to 50 MiB.')
  return (await convert(await readFile(path), { path })).trim()
}

void extract(workerData as string).then(
  markdown => parentPort!.postMessage({ markdown }),
  error => parentPort!.postMessage({ error: error instanceof Error ? error.message : String(error) }),
)
