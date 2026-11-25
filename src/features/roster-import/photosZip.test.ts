import { describe, expect, it } from 'vitest'
import { CFB } from 'xlsx'
import { MAX_PHOTO_BYTES, parsePhotosZip } from './photosZip.ts'

function zipOf(files: Record<string, Uint8Array>, compression = false): ArrayBuffer {
  const z = CFB.utils.cfb_new()
  for (const [name, data] of Object.entries(files)) CFB.utils.cfb_add(z, '/' + name, data)
  const out = CFB.write(z, { fileType: 'zip', type: 'array', compression }) as ArrayBuffer | number[]
  return out instanceof ArrayBuffer ? out : new Uint8Array(out).buffer
}

const img = (n = 10) => new Uint8Array(n).fill(7)

describe('parsePhotosZip', () => {
  it('extrai RA e tipo do nome do arquivo', () => {
    const r = parsePhotosZip(zipOf({ '1200482123099.jpg': img(), '1200482123100.PNG': img(3) }))
    expect(r.ignored).toEqual([])
    expect(r.photos.map((p) => [p.ra, p.contentType, p.data.length])).toEqual([
      ['1200482123099', 'image/jpeg', 10],
      ['1200482123100', 'image/png', 3],
    ])
  })

  it('lê ZIP comprimido (ex.: refeito no Windows)', () => {
    const r = parsePhotosZip(zipOf({ '5.jpeg': img(5000) }, true))
    expect(r.photos[0]).toMatchObject({ ra: '5', contentType: 'image/jpeg' })
    expect(r.photos[0].data.length).toBe(5000)
  })

  it('ignora nome fora do padrão, grande demais e RA repetido', () => {
    const r = parsePhotosZip(
      zipOf({
        'leia-me.txt': img(),
        '7.gif': img(),
        '9.jpg': img(MAX_PHOTO_BYTES + 1),
        '10.jpg': img(),
        '10.png': img(),
      }),
    )
    expect(r.photos.map((p) => p.ra)).toEqual(['10'])
    // A ordem das entradas depende do ZIP; compara como conjunto.
    expect(Object.fromEntries(r.ignored.map((i) => [i.file, i.reason]))).toEqual({
      'leia-me.txt': 'nome deve ser <RA>.jpg ou <RA>.png',
      '7.gif': 'nome deve ser <RA>.jpg ou <RA>.png',
      '9.jpg': 'maior que 1 MB',
      '10.png': 'RA repetido no ZIP',
    })
  })
})
