import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { fillTemplate } from '../../lib/docgen/render.ts'
import { buildDeclarationDocument, buildFichaDocument, type EquivalenceData } from './equivalenceDocument.ts'
import {
  declarationMissing,
  equivalenceFormSchema,
  equivalenceMissing,
  toEquivalenceForm,
  toEquivalenceRow,
  verificationItems,
  type EquivalenceForm,
} from './equivalenceData.ts'

const FICHA = readFileSync(new URL('../../../templates/equivalencia-ficha.docx', import.meta.url))
const DECLARACAO = readFileSync(new URL('../../../templates/equivalencia-declaracao.docx', import.meta.url))
const today = new Date(2027, 2, 15)

const base: EquivalenceData = {
  status: 'submitted',
  student: { ra: '1200482613999', full_name: 'Aluna Exemplo', rg: '11.111.111-1', course: 'ANALISE E DESENV. DE SISTEMAS' },
  period_kind: 'semester',
  request: {
    id: 'e1',
    case_id: 'c1',
    bond_type: 'clt',
    student_period: 5,
    job_title: 'ANALISTA DE SUPORTE',
    admission_date: '2025-03-01',
    period_start: '2025-06-01',
    period_end: '2027-02-28',
    activities: ['Suporte a usuários', 'Manutenção de redes', 'Desenvolvimento de relatórios'],
    declarant_name: 'GERENTE EXEMPLO',
    student_notes: null,
    status: 'submitted',
    decision: null,
    remaining_hours: null,
    decision_reason: null,
    verification: {},
    review_note: null,
    submitted_at: null,
    pre_approved_at: null,
    received_on: null,
    delivered_kinds: null,
    decided_at: null,
    signed_on: null,
    cancel_reason: null,
    cancel_note: null,
    generated_at: null,
    updated_at: '2027-03-01T10:00:00Z',
  },
  attached_kinds: ['eq_ctps', 'eq_declaration', 'eq_rpa_receipt'],
  required_kinds: ['eq_ctps'],
  signature_place: 'Mococa/SP',
  declaration_pending: [],
  pending: [],
}
const withRequest = (r: Partial<EquivalenceData['request']>): EquivalenceData => ({ ...base, request: { ...base.request, ...r } })
const text = (tpl: Buffer, data: Record<string, unknown>) => fillTemplate(tpl, data).getFullText()

describe('ficha de equivalência', () => {
  it('marca os itens pelos anexos e deixa a decisão em branco antes da análise', () => {
    const doc = buildFichaDocument(base, today)
    expect(doc.fileName).toBe('Equivalencia-Ficha-1200482613999.docx')
    const t = text(FICHA, doc.data)
    expect(t).toContain('Aluna Exemplo')
    expect(t).toContain('1200482613999')
    expect(t).toContain('Análise e Desenvolvimento de Sistemas')
    expect(t).toContain('Mococa/SP, 15 de março de 2027')
    expect(t).toMatch(/Cópia do registro na Carteira de Trabalho\s*X/)
    expect(t).toMatch(/Recibo RPA com comprovação de carga horária\s*X/)
    expect(t).not.toMatch(/Contrato Social da Empresa com o nome do aluno\s*X/)
    expect(t).toContain('(    ) Equivalentes à carga horária total')
    expect(t).toContain('cumprir ainda ___ horas')
    expect(t).not.toMatch(/[{}]/)
  })

  it('depois do recebimento, os itens marcados saem do que foi entregue no papel', () => {
    const t = text(FICHA, buildFichaDocument(withRequest({ delivered_kinds: ['eq_ctps', 'eq_final_report'] }), today).data)
    expect(t).toMatch(/Relatório final, constando atividades exercidas\s*X/)
    expect(t).not.toMatch(/Recibo RPA com comprovação de carga horária\s*X/)
  })

  it('decisão parcial: X e horas; não equivalente: X e motivo', () => {
    const partial = text(FICHA, buildFichaDocument(withRequest({ decision: 'partial_equivalence', remaining_hours: 120 }), today).data)
    expect(partial).toContain('( X ) Equivalentes a parte da carga horária')
    expect(partial).toContain('cumprir ainda 120 horas')
    const not = text(FICHA, buildFichaDocument(withRequest({ decision: 'not_equivalent', decision_reason: 'Sem relação com o curso.' }), today).data)
    expect(not).toContain('( X ) Não equivalentes ao Estágio Curricular Supervisionado, pelo(s) motivo(s): Sem relação com o curso.')
    expect(not).toContain('(    ) Equivalentes à carga horária total')
  })
})

describe('declaração de vínculo', () => {
  it('preenche o modelo com 2 a 20 atividades numeradas e deixa data e carimbos para quem assina', () => {
    const doc = buildDeclarationDocument(base)
    const t = text(DECLARACAO, doc.data)
    expect(t).toContain('Aluna Exemplo, com RG nº 11.111.111-1 é funcionário(a) desta empresa')
    expect(t).toContain('desde 01/03/2025, realizando a função de ANALISTA DE SUPORTE')
    expect(t).toContain('período de 01/06/2025 à 28/02/2027')
    expect(t).toContain('ATIVIDADE 001: Suporte a usuários')
    expect(t).toContain('ATIVIDADE 003: Desenvolvimento de relatórios')
    expect(t).not.toContain('ATIVIDADE 004')
    expect(t).toContain('GERENTE EXEMPLO')
    expect(t).toContain('Responsável pelo estágio na empresa')
    expect(t).not.toMatch(/[{}]/)
  })

  it('MEI: assinado pelo contador', () => {
    const t = text(DECLARACAO, buildDeclarationDocument(withRequest({ bond_type: 'mei' })).data)
    expect(t).toContain('é microempreendedor(a) individual (MEI) cliente desta empresa')
    expect(t).toContain('Contador responsável (carimbo com CRC)')
  })

  it('com menos de 2 atividades não gera', () => {
    expect(() => buildDeclarationDocument(withRequest({ activities: ['Só uma', ' '] }))).toThrow(/2 atividades/)
  })
})

describe('formulário', () => {
  const form = (f: Partial<EquivalenceForm>): EquivalenceForm => ({ ...toEquivalenceForm(null), ...f })
  const full = form({
    bond_type: 'clt',
    student_period: '5',
    job_title: 'Analista',
    admission_date: '2025-03-01',
    period_start: '2025-06-01',
    period_end: '2027-02-28',
    declarant_name: 'Gerente',
    activities: [{ text: 'A' }, { text: 'B' }],
  })

  it('começa com 2 linhas de atividade e não grava as vazias', () => {
    expect(toEquivalenceForm(null).activities).toHaveLength(2)
    expect(toEquivalenceRow(form({ activities: [{ text: 'A' }, { text: ' ' }] })).activities).toEqual(['A'])
  })

  it('pendências da declaração e anexos exigidos pelo vínculo', () => {
    expect(declarationMissing(full)).toEqual([])
    // Pré-análise: a declaração não é exigida (o sistema a gera e ela vai assinada no papel).
    expect(equivalenceMissing(full, [])).toEqual(['Anexo: Cópia do registro na Carteira de Trabalho'])
    expect(equivalenceMissing(full, ['eq_ctps'])).toEqual([])
    expect(equivalenceMissing({ ...full, bond_type: 'mei' }, [])).toEqual([
      'Anexo: Certificado de MEI',
      'Anexo: Contrato de prestação de serviços com a empresa tomadora',
    ])
    expect(declarationMissing(form({}))).toContain('Ao menos 2 atividades')
  })

  it('datas: admissão e fim não futuros; período depois da admissão', () => {
    const schema = equivalenceFormSchema('2027-03-15')
    const issues = (f: EquivalenceForm) => {
      const r = schema.safeParse(f)
      return r.success ? [] : r.error.issues.map((i) => i.path.join('.'))
    }
    expect(issues(full)).toEqual([])
    expect(issues({ ...full, period_end: '2027-03-16' })).toEqual(['period_end'])
    expect(issues({ ...full, admission_date: '2025-07-01' })).toEqual(['period_start'])
  })

  it('conferência do coordenador muda com o vínculo (RN-DVE-02)', () => {
    expect(verificationItems('clt').map((v) => v.key)).toContain('ctps_autenticada')
    expect(verificationItems('mei').map((v) => v.key)).toContain('carimbo_crc')
    expect(verificationItems('mei').map((v) => v.key)).not.toContain('carimbo_cnpj')
  })
})
