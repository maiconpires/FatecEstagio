// Dados fictícios. Preenche o template real do relatório parcial.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import Docxtemplater from 'docxtemplater'
import PizZip from 'pizzip'
import { fillTemplate } from '../../lib/docgen/render.ts'
import { buildPartialReportDocument, type PartialReportData } from './partialReportDocument.ts'

const TEMPLATE = readFileSync(new URL('../../../templates/relatorio-parcial.docx', import.meta.url))

const base: PartialReportData = {
  status: 'approved',
  period_kind: 'semester',
  student: { ra: '1200482123099', full_name: 'Fulano de Tal', course: 'ANÁLISE E DESENV. DE SISTEMAS' },
  company_name: 'Empresa Exemplo Ltda',
  max_hours: 660,
  report: {
    id: 'r1',
    case_id: 'c1',
    student_period: 5,
    period_start: '2027-02-01',
    period_end: '2027-06-30',
    hours_logged: 540,
    hiring: 'Processo seletivo com entrevista.',
    schedule_progress: 'Cronograma em dia.',
    preparation: 'Treinamento de uma semana.',
    activities: [
      { activity: 'Levantamento de requisitos', comment: 'Entrevistas com usuários' },
      { activity: 'Desenvolvimento', comment: 'Telas do sistema' },
      { activity: 'Testes', comment: 'Testes com usuários' },
      { activity: 'Implantação', comment: 'Treinamento' },
      { activity: 'Documentação', comment: 'Manual' },
      { activity: 'Suporte', comment: 'Atendimento interno' },
    ],
    difficulties: 'Integração com sistema legado; resolvida com uma API intermediária.',
    course_knowledge: 'Banco de Dados: modelagem. Engenharia de Software: requisitos.',
    new_tools: 'Docker e CI.',
    other_comments: null,
    generated_at: null,
  },
  pending: [],
}

const render = (d: PartialReportData) => {
  const doc = buildPartialReportDocument(d)
  return { doc, text: fillTemplate(TEMPLATE, doc.data).getFullText() }
}

describe('template relatorio-parcial.docx', () => {
  it('tem as tags que o docgen fornece e nenhum texto de exemplo', () => {
    const template = new Docxtemplater(new PizZip(TEMPLATE), { paragraphLoop: true, linebreaks: true }).getFullText()
    const tags = [...new Set([...template.matchAll(/\{[#/]?([a-z_]+)\}/g)].map((m) => m[1]))].sort()
    const doc = buildPartialReportDocument(base)
    const expected = [...new Set([...Object.keys(doc.data), 'numero', 'atividade', 'comentario'])].sort()
    expect(tags).toEqual(expected)
    for (const s of ['Clique ou toque aqui', 'Escolher um item', 'xx horas', 'NOME DO ESTAGIÁRIO', 'Nome da Empresa']) {
      expect(template).not.toContain(s)
    }
  })
})

describe('buildPartialReportDocument', () => {
  it('preenche identificação, período, textos e repete a linha de atividade numerada', () => {
    const { doc, text } = render(base)
    expect(doc.fileName).toBe('Relatorio-Parcial-1200482123099-2027-02-01.docx')
    expect(text).toContain('Nome: Fulano de Tal')
    expect(text).toContain('Matrícula: 1200482123099')
    expect(text).toContain('Análise e Desenvolvimento de Sistemas')
    expect(text).toContain('5º')
    expect(text).toContain('540 horas')
    expect(text).toContain('de 01/02/2027 à 30/06/2027')
    expect(text).toContain('Processo seletivo com entrevista.')
    for (const [i, a] of base.report.activities.entries()) expect(text).toContain(`${i + 1}. ${a.activity}${a.comment}`)
    expect(text).toContain('Docker e CI.')
    expect(text).toContain('Outros comentários desejáveis: —')
    expect(text).toContain('Empresa Exemplo Ltda')
    expect(text).toContain('plano definido em__/___/___')
    expect(text).not.toMatch(/\{[#/]?[a-z_]+\}/)
  })

  it('curso anual: "2º ano"', () => {
    const { text } = render({ ...base, period_kind: 'year', report: { ...base.report, student_period: 2 } })
    expect(text).toContain('2º ano')
  })

  it('campo obrigatório vazio bloqueia o documento', () => {
    expect(() => buildPartialReportDocument({ ...base, report: { ...base.report, hiring: ' ' } })).toThrow(/contratação/)
    expect(() => buildPartialReportDocument({ ...base, report: { ...base.report, activities: [] } })).toThrow(/atividade/)
  })
})
