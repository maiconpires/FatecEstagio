import { describe, expect, it } from 'vitest'
import { emptyPaeForm, emptyScheduleItem, paeFormSchema, paeMissing, toPaeForm, toPaeRow, type PaeForm, type PaeRecord } from './paeData.ts'

const item = { activity: 'A', description: 'D', expected_result: 'R', period_start: '2027-02', period_end: '2027-03' }
const complete: PaeForm = {
  department: 'TI',
  supervisor_name: 'Sueli',
  supervisor_role: 'Analista',
  supervisor_phone: '(19) 3656-0001',
  supervisor_email: 'sueli@x.com',
  plan_defined_on: '2027-01-20',
  schedule_items: [item],
}
const vig = { start: '2027-02-01', end: '2027-07-31' }

describe('paeMissing (espelha pae_pending)', () => {
  it('PAE completo não tem pendências', () => {
    expect(paeMissing(complete, vig)).toEqual([])
  })

  it('data do plano não pode ser anterior ao envio do TCE', () => {
    expect(paeMissing(complete, vig, '2027-01-20')).toEqual([])
    expect(paeMissing(complete, vig, '2027-01-21')).toEqual([
      'Data em que o plano foi definido: não pode ser anterior ao envio do TCE (21/01/2027)',
    ])
  })

  it('lista campos e exige ao menos uma atividade', () => {
    const m = paeMissing(emptyPaeForm, vig)
    expect(m).toContain('E-mail do supervisor')
    expect(m).toContain('Ao menos uma atividade no cronograma')
  })

  it('confere cada atividade: campos, período e vigência do TCE', () => {
    expect(paeMissing({ ...complete, schedule_items: [{ ...item, description: '' }] }, vig)).toEqual([
      'Atividade 1: preencha atividade, descrição e resultado esperado',
    ])
    expect(paeMissing({ ...complete, schedule_items: [{ ...item, period_end: '' }] }, vig)).toEqual([
      'Atividade 1: período (mês de início e de término)',
    ])
    expect(paeMissing({ ...complete, schedule_items: [item, { ...item, period_start: '2027-01' }] }, vig)).toEqual([
      'Atividade 2: período fora da vigência do TCE',
    ])
    expect(paeMissing({ ...complete, schedule_items: [{ ...item, period_start: '2027-05', period_end: '2027-04' }] }, vig)).toEqual([
      'Atividade 1: o término é antes do início',
    ])
  })
})

describe('formulário', () => {
  it('valida e-mail do supervisor e ordem do período', () => {
    expect(paeFormSchema.safeParse(complete).success).toBe(true)
    expect(paeFormSchema.safeParse({ ...complete, supervisor_email: 'x' }).success).toBe(false)
    expect(paeFormSchema.safeParse({ ...complete, schedule_items: [{ ...item, period_start: '2027-05', period_end: '2027-04' }] }).success).toBe(false)
  })

  it('linhas em branco do cronograma não são gravadas; vazios viram null', () => {
    const row = toPaeRow({ ...complete, department: '', schedule_items: [item, { ...emptyScheduleItem }] })
    expect(row.schedule_items).toEqual([item])
    expect(row.department).toBeNull()
  })

  it('PAE novo vem com uma atividade em branco', () => {
    expect(toPaeForm(null)).toMatchObject({ department: '', schedule_items: [emptyScheduleItem] })
    const record = { ...Object.fromEntries(Object.keys(complete).map((k) => [k, null])), schedule_items: [item], status: 'draft' } as unknown as PaeRecord
    expect(toPaeForm(record).schedule_items).toEqual([item])
  })
})
