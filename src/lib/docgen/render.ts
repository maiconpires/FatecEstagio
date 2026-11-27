import Docxtemplater from 'docxtemplater'
import PizZip from 'pizzip'

/**
 * Preenche um template de templates/ (ver templates/README.md). Tag sem valor é erro:
 * nenhum documento sai com campo faltando (constitution §7).
 */
export function fillTemplate(content: ArrayBuffer | Uint8Array, data: Record<string, unknown>): Docxtemplater {
  const doc = new Docxtemplater(new PizZip(content), {
    paragraphLoop: true,
    linebreaks: true,
    nullGetter: (part) => {
      if (!part.module) throw new Error(`Campo sem valor no documento: ${part.value}`)
      return ''
    },
  })
  doc.render(data)
  return doc
}

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

export const toDocxBlob = (doc: Docxtemplater): Blob =>
  doc.getZip().generate({ type: 'blob', mimeType: DOCX_MIME, compression: 'DEFLATE' })

// Os templates entram no build como arquivos estáticos (uma URL por arquivo).
const TEMPLATE_URLS = import.meta.glob('/templates/*.docx', { query: '?url', import: 'default', eager: true }) as Record<
  string,
  string
>

/** Baixa o template pelo nome do arquivo (ex.: "tce-anexo-b.docx"). */
export async function loadTemplate(file: string): Promise<ArrayBuffer> {
  const url = TEMPLATE_URLS[`/templates/${file}`]
  if (!url) throw new Error(`Template não encontrado: ${file}`)
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Não foi possível baixar o template ${file} (${res.status}).`)
  return res.arrayBuffer()
}

/** Dispara o download de um arquivo gerado no navegador. */
export function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
