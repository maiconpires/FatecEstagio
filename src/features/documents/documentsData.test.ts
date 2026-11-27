import { describe, expect, it } from 'vitest'
import { caseAcceptsDocuments, formatBytes, validateDocumentFile } from './documentsData.ts'

const file = (type: string, size: number, name = 'apolice.pdf') => ({ type, size, name })

describe('validateDocumentFile (espelha o bucket e a tabela documents)', () => {
  it('aceita PDF, JPG e PNG até 5 MB', () => {
    expect(validateDocumentFile(file('application/pdf', 1000))).toBeNull()
    expect(validateDocumentFile(file('image/jpeg', 5 * 1024 * 1024))).toBeNull()
    expect(validateDocumentFile(file('image/png', 10))).toBeNull()
  })

  it('recusa outros tipos, arquivo vazio, acima de 5 MB e nome longo', () => {
    expect(validateDocumentFile(file('image/gif', 10))).toMatch(/PDF, JPG ou PNG/)
    expect(validateDocumentFile(file('application/pdf', 0))).toMatch(/vazio/)
    expect(validateDocumentFile(file('application/pdf', 5 * 1024 * 1024 + 1))).toMatch(/5 MB/)
    expect(validateDocumentFile(file('application/pdf', 10, `${'a'.repeat(201)}.pdf`))).toMatch(/longo/)
  })
})

it('formatBytes', () => {
  expect(formatBytes(512)).toBe('512 B')
  expect(formatBytes(1536)).toBe('1,5 KB')
  expect(formatBytes(2.5 * 1024 * 1024)).toBe('2,5 MB')
})

it('processo encerrado ou rescindido não recebe anexos', () => {
  expect(caseAcceptsDocuments('open')).toBe(true)
  expect(caseAcceptsDocuments('active')).toBe(true)
  expect(caseAcceptsDocuments('completed')).toBe(false)
  expect(caseAcceptsDocuments('terminated_early')).toBe(false)
  expect(caseAcceptsDocuments(undefined)).toBe(false)
})
