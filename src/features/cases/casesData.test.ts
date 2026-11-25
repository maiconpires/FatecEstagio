import { describe, expect, it } from 'vitest'
import { newCaseSchema, toCaseRow } from './casesData.ts'

const base = { pcd: false, pcdJustification: '' }
const issues = (v: unknown) => (newCaseSchema.safeParse(v).error?.issues ?? []).map((i) => i.path.join('.'))

describe('newCaseSchema (RF-01/RF-02)', () => {
  it('exige a modalidade', () => {
    expect(issues(base)).toEqual(['modality'])
  })

  it('convencional exige obrigatoriedade; obrigatório exige remuneração', () => {
    expect(issues({ ...base, modality: 'conventional' })).toEqual(['mandatory'])
    expect(issues({ ...base, modality: 'conventional', mandatory: 'yes' })).toEqual(['paid'])
    expect(issues({ ...base, modality: 'conventional', mandatory: 'yes', paid: 'no' })).toEqual([])
    expect(issues({ ...base, modality: 'conventional', mandatory: 'no' })).toEqual([])
  })

  it('exceção PCD exige justificativa', () => {
    const v = { modality: 'conventional', mandatory: 'yes', paid: 'yes', pcd: true }
    expect(issues({ ...v, pcdJustification: '  ' })).toEqual(['pcdJustification'])
    expect(issues({ ...v, pcdJustification: 'Estagiário com deficiência' })).toEqual([])
  })

  it('equivalência não pede as respostas do convencional', () => {
    expect(issues({ ...base, modality: 'equivalence' })).toEqual([])
  })
})

describe('toCaseRow', () => {
  it('não obrigatório vira sempre remunerado', () => {
    expect(toCaseRow({ ...base, modality: 'conventional', mandatory: 'no', paid: 'no' })).toMatchObject({
      is_mandatory: false,
      is_paid: true,
    })
  })

  it('obrigatório respeita a resposta de remuneração', () => {
    expect(toCaseRow({ ...base, modality: 'conventional', mandatory: 'yes', paid: 'no' })).toMatchObject({
      is_mandatory: true,
      is_paid: false,
    })
  })

  it('equivalência grava obrigatoriedade/remuneração nulas e sem PCD', () => {
    expect(toCaseRow({ modality: 'equivalence', mandatory: 'yes', paid: 'yes', pcd: true, pcdJustification: 'x' })).toEqual({
      modality: 'equivalence',
      is_mandatory: null,
      is_paid: null,
      is_pcd_exception: false,
      pcd_justification: null,
    })
  })

  it('justificativa PCD só vai quando há exceção', () => {
    expect(toCaseRow({ modality: 'conventional', mandatory: 'yes', paid: 'yes', pcd: false, pcdJustification: 'x' }).pcd_justification).toBeNull()
  })
})
