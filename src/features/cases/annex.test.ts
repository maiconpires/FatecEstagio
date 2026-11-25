import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { annexFor, tceTemplateFile, type Annex, type TaxIdType } from './annex.ts'

describe('annexFor (RN-TCE-01)', () => {
  it('obrigatório + remunerado = B; obrigatório + não remunerado = C; não obrigatório + remunerado = A', () => {
    expect(annexFor(true, true)).toBe('B')
    expect(annexFor(true, false)).toBe('C')
    expect(annexFor(false, true)).toBe('A')
  })

  it('não obrigatório e não remunerado não existe; resposta faltando não define anexo', () => {
    expect(annexFor(false, false)).toBeNull()
    expect(annexFor(null, true)).toBeNull()
    expect(annexFor(true, null)).toBeNull()
  })
})

describe('tceTemplateFile (RN-TCE-02)', () => {
  it('anexo C usa a variante da concedente', () => {
    expect(tceTemplateFile('C', 'cnpj')).toBe('tce-anexo-c-cnpj.docx')
    expect(tceTemplateFile('C', 'cpf')).toBe('tce-anexo-c-cpf.docx')
    expect(tceTemplateFile('C', 'crea')).toBe('tce-anexo-c-crea.docx')
  })

  it('anexos A e B só existem para CNPJ', () => {
    expect(tceTemplateFile('A', 'cnpj')).toBe('tce-anexo-a.docx')
    expect(tceTemplateFile('B', 'cnpj')).toBe('tce-anexo-b.docx')
    expect(tceTemplateFile('A', 'cpf')).toBeNull()
    expect(tceTemplateFile('B', 'crea')).toBeNull()
  })

  it('todo template apontado existe em templates/', () => {
    const combos: [Annex, TaxIdType][] = (['A', 'B', 'C'] as Annex[]).flatMap((a) =>
      (['cnpj', 'cpf', 'crea'] as TaxIdType[]).map((t): [Annex, TaxIdType] => [a, t]),
    )
    for (const [a, t] of combos) {
      const file = tceTemplateFile(a, t)
      if (file) expect(existsSync(new URL(`../../../templates/${file}`, import.meta.url)), file).toBe(true)
    }
  })
})
