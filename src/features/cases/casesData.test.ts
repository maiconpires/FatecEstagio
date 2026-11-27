import { describe, expect, it } from 'vitest'
import { DEFAULT_COURSE_RULE, isMandatoryFor, newCaseSchema, periodLabel, toCaseRow, type CourseRule } from './casesData.ts'

const AMS: CourseRule = { period_kind: 'year', period_count: 2, mandatory_from: 2 }
const base = { period: '', pcd: false, pcdJustification: '' }
const issues = (v: unknown, rule = DEFAULT_COURSE_RULE) =>
  (newCaseSchema(rule).safeParse(v).error?.issues ?? []).map((i) => i.path.join('.'))

describe('obrigatoriedade pelo período (internship_cases_derive)', () => {
  it('semestral: a partir do 4º semestre; ADS AMS (anual): a partir do 2º ano', () => {
    expect(isMandatoryFor(3, DEFAULT_COURSE_RULE)).toBe(false)
    expect(isMandatoryFor(4, DEFAULT_COURSE_RULE)).toBe(true)
    expect(isMandatoryFor(1, AMS)).toBe(false)
    expect(isMandatoryFor(2, AMS)).toBe(true)
    expect(periodLabel(2, 'year')).toBe('2º ano')
    expect(periodLabel(4, 'semester')).toBe('4º semestre')
  })
})

describe('newCaseSchema (RF-01/RF-02)', () => {
  it('exige a modalidade', () => {
    expect(issues(base)).toEqual(['modality'])
  })

  it('convencional exige o período e a remuneração', () => {
    expect(issues({ ...base, modality: 'conventional' })).toEqual(['period', 'paid'])
    expect(issues({ ...base, modality: 'conventional', period: '7', paid: 'yes' })).toEqual(['period'])
    expect(issues({ ...base, modality: 'conventional', period: '3', paid: 'yes' }, AMS)).toEqual(['period'])
    expect(issues({ ...base, modality: 'conventional', period: '5', paid: 'no' })).toEqual([])
  })

  it('não obrigatório (antes do 4º semestre / 2º ano) precisa ser remunerado', () => {
    expect(issues({ ...base, modality: 'conventional', period: '2', paid: 'no' })).toEqual(['paid'])
    expect(issues({ ...base, modality: 'conventional', period: '1', paid: 'no' }, AMS)).toEqual(['paid'])
    expect(issues({ ...base, modality: 'conventional', period: '2', paid: 'yes' })).toEqual([])
  })

  it('exceção PCD exige justificativa', () => {
    const v = { modality: 'conventional', period: '4', paid: 'yes', pcd: true }
    expect(issues({ ...v, pcdJustification: '  ' })).toEqual(['pcdJustification'])
    expect(issues({ ...v, pcdJustification: 'Estagiário com deficiência' })).toEqual([])
  })

  it('equivalência não pede as respostas do convencional', () => {
    expect(issues({ ...base, modality: 'equivalence' })).toEqual([])
  })
})

describe('toCaseRow', () => {
  it('convencional envia período e remuneração; a obrigatoriedade é do banco', () => {
    expect(toCaseRow({ ...base, modality: 'conventional', period: '4', paid: 'no' })).toEqual({
      modality: 'conventional',
      student_period: 4,
      is_paid: false,
      is_pcd_exception: false,
      pcd_justification: null,
    })
  })

  it('equivalência grava período/remuneração nulos e sem PCD', () => {
    expect(toCaseRow({ modality: 'equivalence', period: '4', paid: 'yes', pcd: true, pcdJustification: 'x' })).toEqual({
      modality: 'equivalence',
      student_period: null,
      is_paid: null,
      is_pcd_exception: false,
      pcd_justification: null,
    })
  })

  it('justificativa PCD só vai quando há exceção', () => {
    expect(toCaseRow({ modality: 'conventional', period: '4', paid: 'yes', pcd: false, pcdJustification: 'x' }).pcd_justification).toBeNull()
  })
})
