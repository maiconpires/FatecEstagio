// Troca a imagem de um desenho do template (marcado pelo nome em wp:docPr — ver
// scripts/build-templates.mjs, PICTURE_NAME) pela imagem enviada, mantendo a proporção.
// Usado no organograma do Relatório Final (T033).
import type PizZip from 'pizzip'

export type ImageType = 'image/png' | 'image/jpeg'

/** Largura × altura em pixels, lidas do cabeçalho do PNG ou do JPEG. */
export function imageSize(bytes: Uint8Array, type: ImageType): { width: number; height: number } {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (type === 'image/png') {
    if (bytes.length < 24 || v.getUint32(0) !== 0x89504e47) throw new Error('Arquivo PNG inválido.')
    return { width: v.getUint32(16), height: v.getUint32(20) }
  }
  if (bytes.length < 4 || v.getUint16(0) !== 0xffd8) throw new Error('Arquivo JPG inválido.')
  let i = 2
  while (i + 9 < bytes.length) {
    if (bytes[i] !== 0xff) {
      i++
      continue
    }
    const marker = bytes[i + 1]
    const len = v.getUint16(i + 2)
    // SOF0–SOF15, exceto DHT (C4), JPG (C8) e DAC (CC): trazem altura e largura.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: v.getUint16(i + 5), width: v.getUint16(i + 7) }
    }
    i += 2 + len
  }
  throw new Error('Não foi possível ler as dimensões do JPG.')
}

const EMU_PER_PX = 9525 // 96 dpi
/** Área útil para a imagem: 16 cm × 20 cm (A4 com as margens do modelo). */
const MAX_W = 16 * 360000
const MAX_H = 20 * 360000

/** Tamanho em EMU que cabe na área útil, sem ampliar além do tamanho natural. */
export function fitEmu(px: { width: number; height: number }) {
  const w = px.width * EMU_PER_PX
  const h = px.height * EMU_PER_PX
  const scale = Math.min(1, MAX_W / w, MAX_H / h)
  return { cx: Math.round(w * scale), cy: Math.round(h * scale) }
}

/** Substitui, no document.xml já preenchido, a imagem do desenho `name`. */
export function replacePicture(zip: PizZip, name: string, bytes: Uint8Array, type: ImageType) {
  const docPath = 'word/document.xml'
  const relsPath = 'word/_rels/document.xml.rels'
  let xml = zip.file(docPath)!.asText()
  const at = xml.search(new RegExp(`<wp:docPr[^>]*name="${name}"`))
  if (at < 0) throw new Error(`Desenho "${name}" não encontrado no template.`)
  const start = xml.lastIndexOf('<wp:inline', at)
  const end = xml.indexOf('</wp:inline>', at) + '</wp:inline>'.length
  if (start < 0 || end < at) throw new Error(`Desenho "${name}" fora do padrão.`)

  const { cx, cy } = fitEmu(imageSize(bytes, type))
  let inline = xml.slice(start, end)
  const rid = /r:embed="([^"]+)"/.exec(inline)?.[1]
  if (!rid) throw new Error(`Desenho "${name}" sem imagem.`)
  inline = inline
    .replace(/<wp:extent cx="\d+" cy="\d+"\/>/, `<wp:extent cx="${cx}" cy="${cy}"/>`)
    .replace(/<a:ext cx="\d+" cy="\d+"\/>/, `<a:ext cx="${cx}" cy="${cy}"/>`)
  xml = xml.slice(0, start) + inline + xml.slice(end)
  zip.file(docPath, xml)

  const ext = type === 'image/png' ? 'png' : 'jpeg'
  const target = `media/${name.toLowerCase()}.${ext}`
  zip.file(`word/${target}`, bytes)
  const rels = zip.file(relsPath)!.asText()
  const relRe = new RegExp(`(<Relationship[^>]*Id="${rid}"[^>]*Target=")[^"]+(")`)
  if (!relRe.test(rels)) throw new Error(`Relacionamento ${rid} não encontrado.`)
  zip.file(relsPath, rels.replace(relRe, `$1${target}$2`))

  const ct = zip.file('[Content_Types].xml')!.asText()
  if (!new RegExp(`Extension="${ext}"`, 'i').test(ct)) {
    zip.file('[Content_Types].xml', ct.replace(/(<Types[^>]*>)/, `$1<Default Extension="${ext}" ContentType="${type}"/>`))
  }
}
