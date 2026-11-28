import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { fillTemplate } from '../../lib/docgen/render.ts'
import { buildAmendmentDocument, buildTerminationDocument, joinList, type AmendmentData, type TerminationData } from './changesDocument.ts'
import {
  amendmentAlert,
  amendmentContext,
  amendmentFormSchema,
  terminationFormSchema,
  toAmendmentForm,
  toAmendmentRow,
  type AmendmentForm,
} from './changesData.ts'

const TATCE = readFileSync(new URL('../../../templates/tatce.docx', import.meta.url))
const RTCE = readFileSync(new URL('../../../templates/rtce.docx', import.meta.url))
const today = new Date(2027, 6, 24)

const context = {
  status: 'approved' as const,
  student: { ra: '1200482613999', full_name: 'Aluna Exemplo', cpf: '12345678909', rg: '11.111.111-1', course: 'ANALISE E DESENV. DE SISTEMAS' },
  company: {
    legal_name: 'Empresa Exemplo Ltda',
    tax_id_value: '11222333000144',
    address: 'Av. Central, 100',
    address_district: 'Centro',
    address_city: 'Mococa',
    address_state: 'SP',
    address_zip: '13730-000',
    legal_rep_name: 'Representante Exemplo',
    legal_rep_cpf: '98765432100',
  },
  tce: {
    annex_type: 'B' as const,
    company_tax_id_type: 'cnpj' as const,
    start_date: '2027-02-01',
    end_date: '2027-08-11',
    signed_on: '2027-01-25',
    monthly_stipend: 700,
  },
  effective_end: '2027-08-11',
  institution: { unit_coordinator_name: 'Diretor Exemplo', signature_place: 'Mococa/SP' },
  pending: [],
}

const amendment: AmendmentData = {
  ...context,
  amendment: {
    id: 'a1',
    case_id: 'c1',
    sequence: 1,
    status: 'approved',
    new_start_date: '2027-08-12',
    new_end_date: '2028-08-11',
    insurance_policy_number: null,
    insurance_company: null,
    corrected_stipend: null,
    corrected_transport_aid: null,
    review_note: null,
    submitted_at: null,
    approved_at: null,
    signed_on: null,
    generated_at: null,
    updated_at: '2027-07-20T10:00:00Z',
  },
}
const withAmendment = (a: Partial<AmendmentData['amendment']>): AmendmentData => ({ ...amendment, amendment: { ...amendment.amendment, ...a } })
const text = (tpl: Buffer, data: Record<string, unknown>) => fillTemplate(tpl, data).getFullText()

describe('Termo Aditivo (TATCE)', () => {
  it('só a renovação: cláusulas 1ª a 4ª, sem apólice nem retificação', () => {
    const doc = buildAmendmentDocument(amendment, today)
    expect(doc.fileName).toBe('TATCE-1-1200482613999.docx')
    const t = text(TATCE, doc.data)
    expect(t).toContain('1º TERMO ADITIVO AO TERMO DE COMPROMISSO DE ESTÁGIO SUPERVISIONADO OBRIGATÓRIO REMUNERADO')
    expect(t).toContain('pessoa jurídica de direito privado, inscrita no CNPJ sob o nº 11.222.333/0001-44')
    expect(t).toContain('com sede na Av. Central, 100, Centro, Mococa/SP, CEP 13730-000')
    expect(t).toContain('inscrito(a) no CPF sob o nº 123.456.789-09')
    expect(t).toContain('Curso Superior de Tecnologia em Análise e Desenvolvimento de Sistemas')
    expect(t).toContain('firmado em 25/01/2027')
    expect(t).toContain(
      'tem por objeto a renovação do Termo de Compromisso de Estágio anteriormente firmado entre as partes e a atualização do período de vigência.',
    )
    expect(t).toContain('renovada pelo período de 12/08/2027 a 11/08/2028')
    expect(t).not.toContain('APÓLICE')
    expect(t).not.toContain('RETIFICAÇÃO')
    expect(t).toContain('CLÁUSULA 3ª – DA RATIFICAÇÃO')
    expect(t).toContain('CLÁUSULA 4ª – DA INTEGRAÇÃO')
    expect(t).toContain('Mococa/SP, 24 de julho de 2027.')
    expect(t).toContain('Diretor Exemplo – Coordenador de Unidade')
    expect(t).not.toMatch(/[{}]/)
  })

  it('com apólice e retificação: numeração contínua e valores por extenso', () => {
    const doc = buildAmendmentDocument(
      withAmendment({ insurance_policy_number: 'AP-77', insurance_company: 'Seguradora Exemplo', corrected_stipend: 750, corrected_transport_aid: '150' }),
      today,
    )
    const t = text(TATCE, doc.data)
    expect(t).toContain(
      'a atualização do período de vigência, a inclusão dos novos dados da apólice de seguro contra acidentes pessoais e a retificação de erro material relativo aos valores da bolsa-auxílio e do auxílio-transporte.',
    )
    expect(t).toContain('CLÁUSULA 3ª – DA APÓLICE DE SEGURO')
    expect(t).toContain('nº AP-77, emitida pela Seguradora Seguradora Exemplo')
    expect(t).toContain('CLÁUSULA 4ª – DA RETIFICAÇÃO DO VALOR DA BOLSA-AUXÍLIO E DO AUXÍLIO-TRANSPORTE')
    expect(t).toContain('Bolsa-Auxílio: R$ 750,00 (setecentos e cinquenta reais) mensais;')
    expect(t).toContain('Auxílio-Transporte: R$ 150,00 (cento e cinquenta reais) mensais;')
    expect(t).toContain('Total Mensal: R$ 900,00 (novecentos reais).')
    expect(t).toContain('CLÁUSULA 5ª – DA RATIFICAÇÃO')
    expect(t).toContain('CLÁUSULA 6ª – DA INTEGRAÇÃO')
    expect(t).not.toMatch(/[{}]/)
  })

  it('só a bolsa corrigida, sem total', () => {
    const t = text(TATCE, buildAmendmentDocument(withAmendment({ corrected_stipend: 800 }), today).data)
    expect(t).toContain('a retificação de erro material relativo ao valor da bolsa-auxílio.')
    expect(t).toContain('CLÁUSULA 3ª – DA RETIFICAÇÃO DO VALOR DA BOLSA-AUXÍLIO')
    expect(t).toContain('Bolsa-Auxílio: R$ 800,00 (oitocentos reais) mensais.')
    expect(t).not.toContain('Total Mensal')
  })

  it('não gera sem CPF do aluno', () => {
    expect(() => buildAmendmentDocument({ ...amendment, student: { ...amendment.student!, cpf: null } }, today)).toThrow(/CPF do aluno/)
  })
})

describe('Rescisão (RTCE)', () => {
  const termination: TerminationData = {
    ...context,
    termination: {
      id: 't1',
      case_id: 'c1',
      status: 'approved',
      termination_date: '2027-07-24',
      reason: 'student_initiative',
      review_note: null,
      submitted_at: null,
      approved_at: null,
      signed_on: null,
      generated_at: null,
      updated_at: '2027-07-20T10:00:00Z',
    },
  }

  it('preenche data, partes e marca só o motivo escolhido', () => {
    const doc = buildTerminationDocument(termination, today)
    expect(doc.fileName).toBe('RTCE-1200482613999.docx')
    const t = text(RTCE, doc.data)
    expect(t).toContain('Mococa/SP, 24 de julho de 2027.')
    expect(t).toContain('a partir de 24/07/2027 fica rescindido')
    expect(t).toContain('firmado na data de 25/01/2027')
    expect(t).toContain('entre a concedente Empresa Exemplo Ltda, inscrita no CNPJ sob o nº 11.222.333/0001-44')
    expect(t).toContain('RG nº 11.111.111-1')
    expect(t).toContain('sob a matrícula nº 1200482613999')
    expect(t).toContain('(   ) Contratação do estagiário em regime CLT')
    expect(t).toContain('( X ) Por iniciativa do estudante')
    expect(t).not.toMatch(/[{}]/)
  })
})

describe('formulários', () => {
  const ctx = amendmentContext('2027-02-01', '2027-08-11', false, true)
  const form = (f: Partial<AmendmentForm>): AmendmentForm => ({ ...toAmendmentForm(null), ...f })
  const errors = (f: Partial<AmendmentForm>) => {
    const r = amendmentFormSchema(ctx).safeParse(form(f))
    return r.success ? [] : r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`)
  }

  it('contexto: nova vigência começa no dia seguinte e vai até 2 anos do início do TCE', () => {
    expect(ctx).toEqual({ newStart: '2027-08-12', maxEnd: '2029-02-01', paid: true })
    expect(amendmentContext('2027-02-01', '2027-08-11', true, false).maxEnd).toBeNull()
  })

  it('valida término, apólice em par e valores', () => {
    expect(errors({ new_end_date: '2028-08-11' })).toEqual([])
    expect(errors({ new_end_date: '2027-08-12' })[0]).toMatch(/^new_end_date: Termina depois de 12\/08\/2027/)
    expect(errors({ new_end_date: '2029-02-02' })[0]).toMatch(/2 anos/)
    expect(errors({ insurance_policy_number: 'AP-1' })[0]).toMatch(/^insurance_company/)
    expect(errors({ fix_values: true })[0]).toMatch(/^corrected_stipend/)
    expect(errors({ fix_values: true, corrected_stipend: '750,00', corrected_transport_aid: '0,00' })[0]).toMatch(/^corrected_transport_aid/)
  })

  it('correção desmarcada não grava valores', () => {
    expect(toAmendmentRow(form({ new_end_date: '2028-08-11', fix_values: false, corrected_stipend: '750,00' }))).toEqual({
      new_end_date: '2028-08-11',
      insurance_policy_number: null,
      insurance_company: null,
      corrected_stipend: null,
      corrected_transport_aid: null,
    })
    expect(toAmendmentRow(form({ fix_values: true, corrected_stipend: '1.100,00', corrected_transport_aid: '150,00' })).corrected_stipend).toBe(1100)
  })

  it('rescisão: entre o início do TCE e antes do término em vigor', () => {
    const schema = terminationFormSchema({ tceStart: '2027-02-01', effectiveEnd: '2027-08-11' })
    expect(schema.safeParse({ termination_date: '2027-07-24', reason: 'clt_hired' }).success).toBe(true)
    expect(schema.safeParse({ termination_date: '2027-01-31', reason: '' }).success).toBe(false)
    expect(schema.safeParse({ termination_date: '2027-08-11', reason: '' }).success).toBe(false)
  })
})

describe('RN-TATCE-01', () => {
  it('avisa a 20 dias do término sem aditivo nem rescisão em andamento', () => {
    expect(amendmentAlert(true, '2027-08-11', '2027-07-22', [], null)).toEqual({ daysLeft: 20, end: '2027-08-11' })
    expect(amendmentAlert(true, '2027-08-11', '2027-07-21', [], null)).toBeNull()
    expect(amendmentAlert(true, '2027-08-11', '2027-08-12', [], null)).toBeNull()
    expect(amendmentAlert(true, '2027-08-11', '2027-08-01', [{ status: 'draft' }], null)).toBeNull()
    expect(amendmentAlert(true, '2027-08-11', '2027-08-01', [{ status: 'signed' }], null)).not.toBeNull()
    expect(amendmentAlert(true, '2027-08-11', '2027-08-01', [], { status: 'submitted' })).toBeNull()
    expect(amendmentAlert(false, '2027-08-11', '2027-08-01', [], null)).toBeNull()
  })

  it('joinList', () => {
    expect(joinList(['a'])).toBe('a')
    expect(joinList(['a', 'b', 'c'])).toBe('a, b e c')
  })
})
