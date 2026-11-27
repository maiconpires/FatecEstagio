// Dados fictícios. Preenche o template real do PAE com o retorno simulado da rpc.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { fillTemplate } from '../../lib/docgen/render.ts'
import { buildPaeDocument, formatPeriod, type PaeDocumentData } from './paeDocument.ts'

const TEMPLATE = new URL('../../../templates/pae-anexo-a1.docx', import.meta.url)

const base: PaeDocumentData = {
  status: 'approved',
  tce_status: 'approved',
  is_mandatory: true,
  period: { number: 4, kind: 'semester' },
  annex_type: 'B',
  student: {
    ra: '1200482123099',
    full_name: 'Fulano de Tal',
    rg: '12.345.678-9',
    course: 'ADS AMS',
    semester: null,
    address_street: 'Av. Brasil, 200',
    address_district: 'Jd. América',
    address_city: 'Mococa',
    address_state: 'SP',
    address_zip: '13730-000',
    phone1: '(19) 99999-0000',
    phone2: null,
    preferred_phone: null,
    email_institutional: 'fulano@aluno.exemplo.br',
    email1: 'fulano@exemplo.com',
    preferred_email: null,
  },
  company: {
    legal_name: 'Empresa Exemplo Ltda',
    tax_id_value: '11222333000181',
    address: 'Rua das Flores, 100',
    address_district: 'Centro',
    address_zip: '13730-001',
    address_city: 'Mococa',
    address_state: 'SP',
    legal_rep_name: 'Carla',
    legal_rep_role: 'Sócia',
    legal_rep_cpf: '11144477735',
    phone: '(19) 3656-0000',
    email: null,
    website: null,
  },
  tce: {
    work_start: '08:00:00',
    work_end: '14:15:00',
    break_start: '11:00:00',
    break_end: '11:15:00',
    last_weekday: 'fri',
    weekly_hours: 30,
    monthly_stipend: 1200,
    insurance_policy_number: 'AP-1',
    insurance_company: 'Seguradora',
    start_date: '2027-02-01',
    end_date: '2027-07-31',
  },
  pae: {
    department: 'Tecnologia da Informação',
    supervisor_name: 'Sueli Supervisora',
    supervisor_role: 'Analista Sênior',
    supervisor_phone: '(19) 3656-0001',
    supervisor_email: 'sueli@exemplo.com.br',
    plan_defined_on: '2027-01-20',
    schedule_items: [
      { activity: 'Levantamento', description: 'Entrevistas', expected_result: 'Requisitos', period_start: '2027-02', period_end: '2027-02' },
      { activity: 'Desenvolvimento', description: 'Telas', expected_result: 'Protótipo', period_start: '2027-03', period_end: '2027-05' },
    ],
    generated_at: null,
  },
  pending: [],
}

const render = (d: PaeDocumentData) => {
  const doc = buildPaeDocument(d)
  return { doc, text: fillTemplate(readFileSync(TEMPLATE), doc.data).getFullText() }
}

describe('buildPaeDocument', () => {
  it('preenche o PAE com dados do TCE aprovado e do próprio PAE', () => {
    const { doc, text } = render(base)
    expect(doc.fileName).toBe('PAE-1200482123099.docx')
    expect(text).toContain('Matrícula: 1200482123099Nome: Fulano de TalCurso Análise e Desenvolvimento de SistemasSemestre 4º')
    expect(text).toContain('Telefone (19) 99999-0000')
    expect(text).toContain('Endereço eletrônico (e-mail): fulano@aluno.exemplo.br')
    expect(text).toContain('Divisão ou departamento de aplicação do estágio: Tecnologia da Informação')
    expect(text).toContain('E-mail: —        Site: —')
    expect(text).toContain('( X ) obrigatório (   ) não obrigatório')
    expect(text).toContain('Início: 01/02/2027 Término: 31/07/2027')
    expect(text).toContain('1.200,00 (mil e duzentos reais)')
    expect(text).toContain('INÍCIO: ___/___/______ TÉRMINO: ___/___/______')
    expect(text).toContain('das 08h00 às 14h15, com intervalo das refeições das 11h00 às 11h15, de 2ª a 6ª feira')
    expect(text).toContain('LevantamentoEntrevistasRequisitosfev/2027')
    expect(text).toContain('DesenvolvimentoTelasProtótipomar/2027 a mai/2027')
    expect(text).toContain('plano definido em20/01/2027')
    expect(text).not.toMatch(/\{[#/]?[a-z_]+\}/)
  })

  it('curso anual (ADS AMS): "2º ano"; sem intervalo: "--h--"', () => {
    const { text } = render({
      ...base,
      period: { number: 2, kind: 'year' },
      tce: { ...base.tce, work_end: '13:00:00', break_start: null, break_end: null },
    })
    expect(text).toContain('Semestre 2º ano')
    expect(text).toContain('das 08h00 às 13h00, com intervalo das refeições das --h-- às --h--, de 2ª a 6ª feira')
  })

  it('não remunerado e não obrigatório', () => {
    const { text } = render({ ...base, annex_type: 'C', is_mandatory: false, tce: { ...base.tce, monthly_stipend: null } })
    expect(text).toContain('(   ) obrigatório ( X ) não obrigatório')
    expect(text).toContain('— (não remunerado)')
  })

  it('campos obrigatórios do PAE bloqueiam o documento', () => {
    expect(() => buildPaeDocument({ ...base, pae: { ...base.pae, supervisor_name: '' } })).toThrow(/supervisor/)
    expect(() => buildPaeDocument({ ...base, pae: { ...base.pae, schedule_items: [] } })).toThrow(/atividade/)
  })
})

it('formatPeriod', () => {
  expect(formatPeriod('2027-02', '2027-02')).toBe('fev/2027')
  expect(formatPeriod('2027-11', '2028-01')).toBe('nov/2027 a jan/2028')
})
