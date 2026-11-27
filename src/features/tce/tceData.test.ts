import { describe, expect, it } from 'vitest'
import {
  dailyMinutes,
  emptyTceForm,
  generationBlockers,
  weeklyFromSchedule,
  missingForGeneration,
  todayIso,
  tceFormSchema,
  toForm,
  toTceRow,
  type TceForm,
  type TceRecord,
} from './tceData.ts'

const complete: TceForm = {
  ...emptyTceForm,
  legal_name: 'Empresa Exemplo Ltda',
  tax_id_type: 'cnpj',
  tax_id_value: '11.222.333/0001-81',
  address: 'Rua das Flores, 100',
  address_district: 'Centro',
  address_zip: '13736-000',
  address_city: 'Mococa',
  address_state: 'SP',
  legal_rep_name: 'Carla Representante',
  legal_rep_role: 'Gerente',
  legal_rep_cpf: '529.982.247-25',
  work_start: '08:00',
  work_end: '14:15',
  break_start: '11:00',
  break_end: '11:15',
  last_weekday: 'fri',
  monthly_stipend: '1.200,00',
  insurance_policy_number: 'AP-1',
  insurance_company: 'Seguradora X',
  start_date: '2027-02-01',
  end_date: '2027-07-31',
}

const errorsOf = (v: TceForm) => (tceFormSchema.safeParse(v).error?.issues ?? []).map((i) => `${i.path.join('.')}: ${i.message}`)

describe('tceFormSchema', () => {
  it('aceita um TCE completo e válido', () => {
    expect(errorsOf(complete)).toEqual([])
  })

  it('rascunho só exige o nome da concedente', () => {
    expect(errorsOf({ ...emptyTceForm, legal_name: 'X' })).toEqual([])
    expect(errorsOf(emptyTceForm)).toEqual(['legal_name: Informe o nome da concedente.'])
  })

  it('valida CNPJ, CPF do representante, CEP e UF', () => {
    expect(errorsOf({ ...complete, tax_id_value: '11.222.333/0001-82' })).toEqual(['tax_id_value: CNPJ inválido'])
    expect(errorsOf({ ...complete, tax_id_type: 'cpf', tax_id_value: '111.111.111-11' })).toEqual(['tax_id_value: CPF inválido'])
    expect(errorsOf({ ...complete, tax_id_type: 'crea', tax_id_value: '5061234567' })).toEqual([])
    expect(errorsOf({ ...complete, legal_rep_cpf: '123' })).toEqual(['legal_rep_cpf: CPF inválido'])
    expect(errorsOf({ ...complete, address_zip: '1373' })).toEqual(['address_zip: CEP no formato 00000-000'])
    expect(errorsOf({ ...complete, address_state: 'sp' })).toEqual(['address_state: UF com 2 letras'])
  })

  it('aplica os limites da Lei 11.788: 30 h semanais e 6 h diárias', () => {
    // 6h × 6 dias = 36h
    expect(errorsOf({ ...complete, last_weekday: 'sat' })).toEqual(['last_weekday: O horário soma 36 horas por semana: o máximo é 30 (Lei 11.788, art. 10)'])
    expect(errorsOf({ ...complete, work_end: '14:30' })).toEqual(['work_end: Jornada acima de 6 horas diárias (Lei 11.788, art. 10)'])
  })

  it('confere horários, intervalo e vigência', () => {
    expect(errorsOf({ ...complete, work_end: '07:00' })).toContain('work_end: Saída deve ser depois da entrada')
    expect(errorsOf({ ...complete, break_start: '07:30' })).toEqual(['break_start: Intervalo fora do horário'])
    expect(errorsOf({ ...complete, end_date: '2027-01-01' })).toEqual(['end_date: Término deve ser depois do início'])
    expect(errorsOf({ ...complete, monthly_stipend: '12,345' })).toEqual(['monthly_stipend: Valor no formato 1.200,00'])
  })
})

describe('horas semanais calculadas (trigger tce_documents_derive)', () => {
  it('o horário precisa fechar em horas inteiras por semana', () => {
    // 08h00–14h00 com 15 min de intervalo = 5h45 por dia; × 5 = 28h45.
    expect(errorsOf({ ...complete, work_end: '14:00' })).toEqual([
      'last_weekday: O horário soma 28h45 por semana: a jornada semanal precisa fechar em horas inteiras',
    ])
    expect(weeklyFromSchedule(complete)).toBe(30 * 60)
  })

  it('intervalo é opcional: sem intervalo, 08h00–13h00 de 2ª a sábado = 30h', () => {
    const noBreak = { ...complete, work_end: '13:00', break_start: '', break_end: '', last_weekday: 'sat' as const }
    expect(errorsOf(noBreak)).toEqual([])
    expect(weeklyFromSchedule(noBreak)).toBe(30 * 60)
    expect(missingForGeneration(noBreak, 'B')).toEqual([])
  })

  it('intervalo: os dois horários ou nenhum, e no mínimo 10 minutos', () => {
    expect(errorsOf({ ...complete, break_end: '' })).toEqual(['break_end: Informe o fim do intervalo (ou deixe os dois em branco)'])
    expect(errorsOf({ ...complete, break_start: '' })).toEqual(['break_start: Informe o início do intervalo (ou deixe os dois em branco)'])
    expect(errorsOf({ ...complete, work_end: '14:05', break_end: '11:05' })).toEqual(['break_end: Intervalo de no mínimo 10 minutos'])
  })

  it('não confere a soma enquanto o próprio horário estiver errado', () => {
    expect(errorsOf({ ...complete, break_start: '07:30' })).toEqual(['break_start: Intervalo fora do horário'])
  })
})

describe('generationBlockers (constitution §4)', () => {
  it('vigência começando antes de hoje impede gerar; hoje ou depois, não', () => {
    expect(generationBlockers({ ...complete, start_date: '2027-01-31' }, '2027-02-01')).toHaveLength(1)
    expect(generationBlockers({ ...complete, start_date: '2027-02-01' }, '2027-02-01')).toEqual([])
    expect(generationBlockers({ ...complete, start_date: '' }, '2027-02-01')).toEqual([])
  })

  it('hoje no fuso de Mococa', () => {
    // 01h00 UTC de 1º/fev ainda é 31/jan em São Paulo (UTC−3).
    expect(todayIso(new Date('2027-02-01T01:00:00Z'))).toBe('2027-01-31')
  })
})

describe('dailyMinutes', () => {
  it('desconta o intervalo', () => {
    expect(dailyMinutes(complete)).toBe(6 * 60)
    expect(dailyMinutes({ ...complete, break_start: '', break_end: '' })).toBe(6 * 60 + 15)
    expect(dailyMinutes({ ...complete, work_start: '' })).toBeNull()
  })
})

describe('missingForGeneration (constitution §7)', () => {
  it('TCE completo não tem pendências', () => {
    expect(missingForGeneration(complete, 'B')).toEqual([])
  })

  it('lista o que falta, incluindo a bolsa só nos anexos remunerados', () => {
    const draft = { ...emptyTceForm, legal_name: 'X' }
    expect(missingForGeneration(draft, 'B')).toContain('Valor da bolsa-estágio')
    expect(missingForGeneration(draft, 'C')).not.toContain('Valor da bolsa-estágio')
    expect(missingForGeneration({ ...complete, insurance_policy_number: '' }, 'B')).toEqual(['Número da apólice de seguro'])
  })
})

describe('conversões', () => {
  it('anexo C nunca envia bolsa; valores vazios viram null', () => {
    expect(toTceRow(complete, 'C').monthly_stipend).toBeNull()
    expect(toTceRow(complete, 'B').monthly_stipend).toBe(1200)
    expect(toTceRow({ ...complete, insurance_company: '' }, 'B').insurance_company).toBeNull()
  })

  it('registro do banco volta ao formulário sem truncar textos', () => {
    const record = {
      id: 't', case_id: 'c', annex_type: 'B', company_tax_id_type: 'cnpj', status: 'draft',
      work_start: '08:00:00', work_end: '14:15:00', break_start: '11:00:00', break_end: '11:15:00',
      last_weekday: 'fri', weekly_hours: 30, monthly_stipend: 1200, insurance_policy_number: 'AP-123456789',
      insurance_company: 'Seguradora Exemplo S.A.', start_date: '2027-02-01', end_date: '2027-07-31',
      company: { id: 'co', ...Object.fromEntries(Object.keys(emptyTceForm).map((k) => [k, null])), legal_name: 'Empresa', tax_id_type: 'cnpj' },
    } as unknown as TceRecord
    expect(toForm(record)).toMatchObject({
      work_start: '08:00',
      break_end: '11:15',
      monthly_stipend: '1.200,00',
      insurance_policy_number: 'AP-123456789',
      insurance_company: 'Seguradora Exemplo S.A.',
      legal_name: 'Empresa',
      address: '',
    })
  })
})
