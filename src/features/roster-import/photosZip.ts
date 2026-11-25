import { CFB } from 'xlsx'

/** Mesmo limite do bucket student-photos (migração 20261125000000). */
export const MAX_PHOTO_BYTES = 1024 * 1024

const CONTENT_TYPES: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' }

/** Parte usada do container lido por CFB.read (o xlsx não exporta a tipagem). */
type CfbContainer = {
  FullPaths: string[]
  FileIndex: { type: number; content?: Uint8Array | number[] }[]
}

export type StudentPhoto = { ra: string; contentType: string; data: Uint8Array }
export type ParsedPhotos = { photos: StudentPhoto[]; ignored: { file: string; reason: string }[] }

/**
 * Lê o ZIP de fotos do exportador do SIGA: um arquivo `<RA>.jpg|png` por aluno,
 * em qualquer pasta do ZIP. O RA vem do nome do arquivo.
 */
export function parsePhotosZip(buf: ArrayBuffer): ParsedPhotos {
  const zip = CFB.read(new Uint8Array(buf), { type: 'array' }) as CfbContainer
  const photos: StudentPhoto[] = []
  const ignored: ParsedPhotos['ignored'] = []
  const seen = new Set<string>()

  zip.FileIndex.forEach((entry, i) => {
    if (entry.type !== 2) return // 2 = arquivo; pastas e raiz ficam de fora
    const path = zip.FullPaths[i]
    const file = path.split('/').pop() ?? ''
    if (file.startsWith('\u0001') || file.startsWith('.') || path.includes('__MACOSX/')) return // metadados

    const m = file.match(/^(.+)\.([a-z0-9]+)$/i)
    const ra = m?.[1].trim() ?? ''
    const contentType = m ? CONTENT_TYPES[m[2].toLowerCase()] : undefined
    const data = entry.content instanceof Uint8Array ? entry.content : new Uint8Array(entry.content ?? [])

    if (!ra || !contentType) ignored.push({ file, reason: 'nome deve ser <RA>.jpg ou <RA>.png' })
    else if (data.length === 0) ignored.push({ file, reason: 'arquivo vazio' })
    else if (data.length > MAX_PHOTO_BYTES) ignored.push({ file, reason: 'maior que 1 MB' })
    else if (seen.has(ra)) ignored.push({ file, reason: 'RA repetido no ZIP' })
    else {
      seen.add(ra)
      photos.push({ ra, contentType, data })
    }
  })

  return { photos, ignored }
}
